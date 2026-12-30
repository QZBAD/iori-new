// functions/api/analytics.js
// 管理后台「访问统计」：服务端调用 Cloudflare GraphQL Analytics。
// 需要在 Pages 环境变量中配置：
//   CF_API_TOKEN  仅含 Analytics Read 权限的 API Token（加密变量）
//   CF_ZONE_ID    本站域名对应的 Zone ID
// 结果缓存到 KV 1 小时，避免触发 GraphQL 限流（971）。

import { isAdminAuthenticated, errorResponse, jsonResponse } from '../_middleware';

const CACHE_KEY = 'analytics_dashboard_v1';
const CACHE_TTL = 3600;

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

async function gql(env, start, end, extra = '') {
  const query = `query($zone:String!){viewer{zones(filter:{zoneTag:$zone}){httpRequests1dGroups(limit:100,filter:{date_geq:"${start}",date_leq:"${end}"},orderBy:[date_ASC]){dimensions{date} sum{requests pageViews bytes threats cachedRequests ${extra}} uniq{uniques}}}}}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.CF_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables: { zone: env.CF_ZONE_ID } }),
    });
    const data = await res.json().catch(() => null);
    const groups = data?.data?.viewer?.zones?.[0]?.httpRequests1dGroups;
    if (Array.isArray(groups)) return groups;
    // 971 = 查询限流，稍等重试
    await new Promise(r => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw new Error('Cloudflare Analytics 查询失败（可能被限流），请稍后再试');
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!(await isAdminAuthenticated(request, env))) {
    return errorResponse('Unauthorized', 401);
  }
  if (!env.CF_API_TOKEN || !env.CF_ZONE_ID) {
    return errorResponse('未配置 CF_API_TOKEN / CF_ZONE_ID 环境变量', 503);
  }

  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1';

  if (!refresh && env.NAV_AUTH) {
    const cached = await env.NAV_AUTH.get(CACHE_KEY).catch(() => null);
    if (cached) return jsonResponse(JSON.parse(cached));
  }

  try {
    const today = new Date();
    const dailyMap = new Map();
    // GraphQL 单次查询窗口限 7 天，分 4 段取最近 28 天
    for (let w = 0; w < 4; w++) {
      const end = new Date(today.getTime() - w * 7 * 86400000);
      const start = new Date(end.getTime() - 6 * 86400000);
      const rows = await gql(env, fmtDate(start), fmtDate(end));
      for (const row of rows) dailyMap.set(row.dimensions.date, row);
    }
    const daily = [...dailyMap.values()].sort((a, b) =>
      a.dimensions.date.localeCompare(b.dimensions.date));

    const end7 = fmtDate(today);
    const start7 = fmtDate(new Date(today.getTime() - 6 * 86400000));
    const breakdown = await gql(env, start7, end7,
      'responseStatusMap{edgeResponseStatus requests} countryMap{clientCountryName requests} browserMap{uaBrowserFamily pageViews} contentTypeMap{edgeResponseContentTypeName requests}');

    const payload = {
      generatedAt: new Date().toISOString(),
      daily,
      breakdown,
    };

    if (env.NAV_AUTH) {
      await env.NAV_AUTH.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: CACHE_TTL })
        .catch(() => {});
    }
    return jsonResponse(payload);
  } catch (e) {
    return errorResponse(e.message || '统计查询失败', 502);
  }
}
