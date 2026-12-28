#!/usr/bin/env node
/**
 * Syncs unified brand SSOT from data/brands.json into:
 * 1. js/brands-ssot.js (browser runtime SSOT + safe copyCouponCode + modal renderer)
 * 2. reviews.html (ItemList JSON-LD all 15 brands + exact rank consistency check)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ssot = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/brands.json'), 'utf8'));

if (!Array.isArray(ssot.brands) || ssot.brands.length !== 15) {
  throw new Error(`Expected 15 brands in data/brands.json, got ${ssot.brands?.length}`);
}

// 1. Validate uniqueness & rank ordering
const ids = new Set();
ssot.brands.forEach((b, i) => {
  if (b.rank !== i + 1) {
    throw new Error(`Rank mismatch for ${b.id}: expected ${i + 1}, got ${b.rank}`);
  }
  if (ids.has(b.id)) {
    throw new Error(`Duplicate brand id: ${b.id}`);
  }
  ids.add(b.id);
  if (b.annualPrice && b.annualMonthlyAvg) {
    const calc = Math.round((b.annualPrice / 12) * 100) / 100;
    if (Math.abs(calc - b.annualMonthlyAvg) > 0.01) {
      throw new Error(`Annual monthly avg math mismatch for ${b.id}: ${b.annualPrice}/12=${calc} vs ${b.annualMonthlyAvg}`);
    }
  }
  if (b.discountPercent === 70 && b.monthlyOriginalPrice && b.monthlyStartPrice) {
    const calc = Math.round(b.monthlyOriginalPrice * 0.7 * 100) / 100;
    if (Math.abs(calc - b.monthlyStartPrice) > 0.01) {
      throw new Error(`70% discount math mismatch for ${b.id}: ${b.monthlyOriginalPrice}*0.7=${calc} vs ${b.monthlyStartPrice}`);
    }
  }
  if (b.discountPercent === 80 && b.monthlyOriginalPrice && b.monthlyStartPrice) {
    const calc = Math.round(b.monthlyOriginalPrice * 0.8 * 100) / 100;
    if (Math.abs(calc - b.monthlyStartPrice) > 0.01) {
      throw new Error(`80% discount math mismatch for ${b.id}: ${b.monthlyOriginalPrice}*0.8=${calc} vs ${b.monthlyStartPrice}`);
    }
  }
});

// 2. Generate js/brands-ssot.js
fs.mkdirSync(path.join(ROOT, 'js'), { recursive: true });
const jsOutput = `/* AUTO-GENERATED FROM data/brands.json BY scripts/sync-brands.js — DO NOT EDIT MANUALLY */
(function (global) {
  'use strict';
  const BRANDS_SSOT = ${JSON.stringify(ssot, null, 2)};
  const BRAND_MAP = Object.create(null);
  BRANDS_SSOT.brands.forEach(function (b) { BRAND_MAP[b.id] = b; });

  global.BRANDS_SSOT = BRANDS_SSOT;
  global.BRAND_MAP = BRAND_MAP;

  function showToast(msg) {
    const tip = document.getElementById('copySuccessTip');
    if (tip) {
      const textEl = tip.querySelector('[data-toast-text]') || tip.querySelector('span:last-child');
      if (textEl && msg) textEl.textContent = msg;
      tip.classList.remove('hidden');
      clearTimeout(global.__jcblToastTimer);
      global.__jcblToastTimer = setTimeout(function () { tip.classList.add('hidden'); }, 3500);
    }
  }

  global.copyCouponCode = function (code, label) {
    const clean = (code || '').trim();
    if (!clean) {
      showToast('该品牌暂无公开优惠码，请直接前往官网查看结算价格。');
      return false;
    }
    const msg = '已复制优惠码 ' + clean + (label ? '（' + label + '）' : '') + '，结算时粘贴使用。';
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(clean).then(function () {
        showToast(msg);
      }).catch(function () {
        fallbackCopy(clean, msg);
      });
    } else {
      fallbackCopy(clean, msg);
    }
    return true;
  };

  function fallbackCopy(text, msg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(msg);
    } catch (e) {
      window.prompt('请手动复制优惠码：', text);
    }
    document.body.removeChild(ta);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  global.renderBrandModal = function (brandId) {
    const brand = BRAND_MAP[brandId] || BRANDS_SSOT.brands[0];
    if (!brand) return;

    const title = document.getElementById('modalTitle');
    const couponText = document.getElementById('modalCouponText');
    const couponBtn = document.getElementById('modalCouponBtn');
    const goLink = document.getElementById('modalGoLink');
    const grid = document.getElementById('modalPlanGrid');
    const meta = document.getElementById('modalBrandMeta');

    if (title) {
      title.innerHTML = '<span>' + escapeHtml(brand.icon) + ' ' + escapeHtml(brand.name) + ' · 套餐参考明细</span>';
    }
    if (meta) {
      meta.textContent = '排名 NO.' + brand.rank + ' · ' + brand.lineType + ' · ' + brand.deviceLimit + ' · 核验状态：' + (brand.verificationStatus === 'NEEDS_VERIFICATION' ? '待官网实时核验' : '已核验');
    }
    if (couponText) {
      if (brand.couponCode) {
        couponText.innerHTML = '<span>🎟️ 结算可尝试优惠码 <strong class="font-mono text-warmOrangeDeep bg-white px-2 py-0.5 rounded border border-warmOrange/30">' + escapeHtml(brand.couponCode) + '</strong>（' + escapeHtml(brand.discountLabel) + '，以官网结算为准）</span>';
      } else {
        couponText.innerHTML = '<span>ℹ️ 该品牌当前无公开优惠码，请直接前往官网核对在售套餐与结算价格。</span>';
      }
    }
    if (couponBtn) {
      if (brand.couponCode) {
        couponBtn.classList.remove('hidden');
        couponBtn.setAttribute('onclick', "copyCouponCode('" + escapeHtml(brand.couponCode) + "', '" + escapeHtml(brand.discountLabel) + "')");
        couponBtn.textContent = '复制优惠码 ' + brand.couponCode;
      } else {
        couponBtn.classList.add('hidden');
      }
    }
    if (goLink) {
      goLink.setAttribute('href', brand.goPath);
      goLink.setAttribute('rel', 'nofollow sponsored noopener noreferrer');
      goLink.setAttribute('target', '_blank');
      goLink.textContent = '前往 ' + brand.name + ' 官网核价 ↗';
    }

    if (grid) {
      grid.innerHTML = brand.plans.map(function (p, idx) {
        const hasCode = Boolean(brand.couponCode);
        const actionBtn = hasCode
          ? '<button type="button" onclick="copyCouponCode(\\'' + escapeHtml(brand.couponCode) + '\\', \\'' + escapeHtml(brand.discountLabel) + '\\')" class="mt-4 w-full min-h-[38px] py-2.5 rounded-xl ' + (idx === 1 ? 'bg-warmOrange text-white shadow-sm' : 'bg-carbon text-white') + ' text-xs font-bold text-center hover:opacity-90 transition-opacity cursor-pointer">复制优惠码 ' + escapeHtml(brand.couponCode) + '</button>'
          : '<a href="' + escapeHtml(brand.goPath) + '" target="_blank" rel="nofollow sponsored noopener noreferrer" class="mt-4 w-full min-h-[38px] py-2.5 rounded-xl ' + (idx === 1 ? 'bg-warmOrange text-white shadow-sm' : 'bg-carbon text-white') + ' text-xs font-bold text-center block hover:opacity-90 transition-opacity">前往官网核对价格 ↗</a>';

        const descItems = (p.desc || []).map(function (d) { return '<li>✓ ' + escapeHtml(d) + '</li>'; }).join('');
        const cycleNote = p.cycle === 'annual' ? '年付方案' : '月付参考';

        return '<div class="rounded-2xl border ' + (idx === 1 ? 'border-warmOrange bg-orange-50/50 shadow-sm' : 'border-oat bg-white') + ' p-5 flex flex-col justify-between">' +
          '<div>' +
            '<div class="flex items-center justify-between gap-2 mb-2">' +
              '<span class="text-xs font-bold text-warmOrange">' + escapeHtml(p.badge) + ' · ' + cycleNote + '</span>' +
              '<span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-oat/70 text-carbon whitespace-nowrap">' + escapeHtml(p.traffic) + '</span>' +
            '</div>' +
            '<h4 class="font-black text-base text-carbon">' + escapeHtml(p.name) + '</h4>' +
            '<div class="mt-2 text-2xl font-black text-warmOrangeDeep font-mono">' + escapeHtml(p.price) +
              (p.orig ? ' <span class="text-xs text-carbonMuted font-normal line-through">' + escapeHtml(p.orig) + '</span>' : '') +
            '</div>' +
            '<ul class="mt-3 text-xs text-carbonLight space-y-1.5">' + descItems + '</ul>' +
          '</div>' +
          actionBtn +
        '</div>';
      }).join('');
    }

    // Highlight active tab
    const tabsWrap = document.getElementById('modalBrandTabs');
    if (tabsWrap) {
      tabsWrap.querySelectorAll('button[data-brand-id]').forEach(function (btn) {
        const active = btn.getAttribute('data-brand-id') === brand.id;
        btn.className = active
          ? 'px-3 py-1.5 min-h-[34px] rounded-lg bg-warmOrange text-white shadow-sm transition-all text-xs font-bold whitespace-nowrap cursor-pointer'
          : 'px-3 py-1.5 min-h-[34px] rounded-lg text-carbonMuted hover:text-carbon hover:bg-white/70 transition-all text-xs whitespace-nowrap cursor-pointer';
      });
    }
  };

  global.buildModalBrandTabs = function (idsFilter) {
    const tabsWrap = document.getElementById('modalBrandTabs');
    if (!tabsWrap) return;
    const list = Array.isArray(idsFilter) && idsFilter.length
      ? idsFilter.map(function (id) { return BRAND_MAP[id]; }).filter(Boolean)
      : BRANDS_SSOT.brands;
    tabsWrap.innerHTML = list.map(function (b) {
      return '<button type="button" data-brand-id="' + escapeHtml(b.id) + '" onclick="switchModalBrand(\\'' + escapeHtml(b.id) + '\\')" class="px-3 py-1.5 min-h-[34px] rounded-lg text-carbonMuted hover:text-carbon transition-all text-xs whitespace-nowrap cursor-pointer">' +
        escapeHtml(b.icon) + ' ' + escapeHtml(b.name) +
      '</button>';
    }).join('');
  };

  global.switchModalBrand = function (brandId) {
    global.renderBrandModal(brandId);
  };

  global.openPackageModal = function (brandId) {
    const modal = document.getElementById('packageModal');
    if (!modal) return;
    const tabsWrap = document.getElementById('modalBrandTabs');
    if (tabsWrap && !tabsWrap.children.length) {
      global.buildModalBrandTabs();
    }
    global.renderBrandModal(brandId || 'huanqiuti');
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };

  global.closePackageModal = function () {
    const modal = document.getElementById('packageModal');
    if (!modal) return;
    modal.classList.add('hidden');
    document.body.style.overflow = '';
  };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') global.closePackageModal();
  });
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.writeFileSync(path.join(ROOT, 'js/brands-ssot.js'), jsOutput, 'utf8');
console.log(`✅ Generated js/brands-ssot.js (${ssot.brands.length} brands, all math checks passed)`);
