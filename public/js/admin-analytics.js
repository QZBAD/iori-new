(function () {
  let loaded = false;

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function aggregate(breakdown, key, labelOf, valueOf) {
    const map = new Map();
    for (const day of breakdown || []) {
      for (const item of day.sum?.[key] || []) {
        const label = String(labelOf(item));
        map.set(label, (map.get(label) || 0) + valueOf(item));
      }
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }

  function barRows(pairs) {
    const total = pairs.reduce((s, [, v]) => s + v, 0) || 1;
    return pairs.map(([label, value]) => `
      <div class="flex items-center gap-3 my-2 text-sm">
        <span class="w-24 text-gray-600 truncate">${esc(label)}</span>
        <div style="flex:1;height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden">
          <div style="height:100%;background:#f59e0b;width:${(value / total * 100).toFixed(1)}%"></div>
        </div>
        <b class="w-16 text-right">${value.toLocaleString()}</b>
      </div>`).join('');
  }

  const COUNTRY = { NL: '荷兰', IN: '印度', US: '美国', CN: '中国', HK: '香港', FR: '法国', DE: '德国', PL: '波兰', SG: '新加坡', JP: '日本', GB: '英国', TW: '台湾' };

  function render(data) {
    const el = document.getElementById('analyticsContent');
    if (!el) return;
    const daily = data.daily || [];
    const sum = f => daily.reduce((s, d) => s + f(d), 0);
    const pageViews = sum(d => d.sum.pageViews);
    const requests = sum(d => d.sum.requests);
    const uniques = sum(d => d.uniq.uniques);
    const threats = sum(d => d.sum.threats);
    const mb = (sum(d => d.sum.bytes) / 1e6).toFixed(1);
    const maxPv = Math.max(...daily.map(d => d.sum.pageViews), 1);

    const bars = daily.map(d => `
      <div class="flex-1 flex flex-col items-center justify-end h-full"
           title="${esc(d.dimensions.date)} 页面浏览 ${d.sum.pageViews} · 访客 ${d.uniq.uniques}">
        <div style="width:100%;background:#3b82f6;border-radius:3px 3px 0 0;height:${Math.max(2, d.sum.pageViews / maxPv * 150)}px"></div>
        <span style="font-size:10px;color:#9ca3af;margin-top:4px">${esc(d.dimensions.date.slice(8))}</span>
      </div>`).join('');

    const card = (n, l) => `
      <div class="bg-white border border-gray-200 rounded-xl p-4">
        <div class="text-2xl font-bold">${n}</div>
        <div class="text-gray-500 text-sm mt-1">${l}</div>
      </div>`;
    const panel = (title, body) => `
      <div class="bg-white border border-gray-200 rounded-xl p-4">
        <h3 class="font-bold mb-3">${title}</h3>${body}
      </div>`;

    el.innerHTML = `
      <div class="text-gray-500 text-sm mb-4">数据来源 Cloudflare · 最近 28 天 · 更新于 ${esc(new Date(data.generatedAt).toLocaleString())}
        <button id="analyticsRefresh" class="ml-3 px-3 py-1 border border-gray-300 rounded bg-white hover:bg-gray-50">刷新</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">
        ${card(pageViews.toLocaleString(), '页面浏览（28天）')}
        ${card(requests.toLocaleString(), '总请求')}
        ${card(uniques.toLocaleString(), '访客（按天累加）')}
        ${card(mb + ' MB', '流量')}
        ${card(threats.toLocaleString(), '被拦威胁请求')}
      </div>
      <div class="bg-white border border-gray-200 rounded-xl p-4 mb-4">
        <h3 class="font-bold mb-3">每天页面浏览量</h3>
        <div style="display:flex;align-items:flex-end;gap:3px;height:180px">${bars}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">
        ${panel('访客地区（近7天请求）', barRows(aggregate(data.breakdown, 'countryMap', i => COUNTRY[i.clientCountryName] || i.clientCountryName, i => i.requests)))}
        ${panel('浏览器（近7天页面浏览）', barRows(aggregate(data.breakdown, 'browserMap', i => i.uaBrowserFamily, i => i.pageViews)))}
        ${panel('响应状态（近7天）', barRows(aggregate(data.breakdown, 'responseStatusMap', i => i.edgeResponseStatus, i => i.requests)))}
        ${panel('内容类型（近7天）', barRows(aggregate(data.breakdown, 'contentTypeMap', i => i.edgeResponseContentTypeName, i => i.requests)))}
      </div>`;
    document.getElementById('analyticsRefresh')?.addEventListener('click', () => load(true));
  }

  async function load(force) {
    const el = document.getElementById('analyticsContent');
    if (!el || (loaded && !force)) return;
    el.innerHTML = '<p class="text-gray-500">正在加载访问统计…</p>';
    try {
      const res = await fetch('/api/analytics' + (force ? '?refresh=1' : ''));
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || '加载失败');
      loaded = true;
      render(data);
    } catch (e) {
      el.innerHTML = `<p class="text-red-600">访问统计加载失败：${esc(e.message)}</p>`;
    }
  }

  window.fetchAnalytics = () => load(false);
})();
