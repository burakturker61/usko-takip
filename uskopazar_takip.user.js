// ==UserScript==
// @name         USKO Pazar Atlas Fırsat Takibi
// @namespace    burak-uskopazar
// @version      4.24
// @description  Takip listesindeki itemlerde seçilen Atlas kanallarında Sell < Buy (vergi sonrası) fırsatını turlarla kontrol eder
// @match        https://www.uskopazar.com/*
// @match        https://uskopazar.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// @updateURL    https://raw.githubusercontent.com/burakturker61/usko-takip/main/uskopazar_takip.user.js
// @downloadURL  https://raw.githubusercontent.com/burakturker61/usko-takip/main/uskopazar_takip.user.js
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;   // 4.15: "Son veri" için açılan gizli çerçevede çalışma
  if (window.__uskTakip) { window.__uskTakip.show(); return; }

  // ================= AYARLAR =================
  const KANALLAR = { ATLAS3: 16, ATLAS4: 17, ATLAS5: 18, ATLAS6: 19 };  // Sitedeki kanal kodları
  const FAMILY_TYPE = 105;           // Tüm Atlas kanalları birlikte
  const TUR_SURESI_MS = 180000;      // Bir tur 3 dk; itemler bu süreye eşit aralıkla yayılır
  const VERGI = 0.03;                // Buy pazara satarken kesilen vergi (%3)
  const MIN_NET_KAR = 1;             // Bu tutarın altındaki net kâr fırsat sayılmaz
  const YENILEME_DK = 45;            // Sayfayı bu kadar dakikada bir yenile (sadece Tampermonkey ile çalışırken)
  const VARSAYILAN_AYAR = { kanallar: ['ATLAS4'], capraz: true, dusuk: 10, dusukUyari: false, ses: true, server: 50, serverUyari: true, minKar: 5 };
  // minKar (4.16): yeşil fırsatın kâr oranı bu %'nin altındaysa ses, Chrome bildirimi ve Telegram mesajı gelmez; sadece panelde görünür (0 = sınır yok)
  // server: Sell pazarda en ucuz Atlas serverindeki fiyat, diğer serverlerin en ucuzundan en az % kaç düşükse mavi uyarı (0 = kapalı). 4.17: en az 2 başka serverde Sell ilanı şart.
  //         Fark ucuz fiyata göre hesaplanır: %60 → 1.000.000'a karşı diğer serverlerde en az 1.600.000  // dusuk: Sell, Buy'ın en fazla % kaç üstündeyse "düşük fırsat" (0 = kapalı)
  const VARSAYILAN_LISTE = [
    ['111210001', 'Shard (+1)'],
    ['168410001', 'Iron Bow (+1)'],
    ['245004007', 'Rogue Chitin Gauntlets (+7)'],
    ['245005007', 'Rogue Chitin Boots (+7)'],
    ['245005517', 'Rogue Chitin Boots (+7) [517]'],
    ['245001007', 'Rogue Chitin Armor Pauldron (+7)'],
    ['245003007', 'Rogue Chitin Helmet (+7)'],
    ['245002007', 'Rogue Chitin Armor Pants (+7)'],
    ['111110007', 'Mirage Dagger (+7)'],
    ['262001007', 'Mage Linen Robe (+7)'],
    ['262003007', 'Mage Linen Cap (+7)'],
    ['262004007', 'Mage Leather Gloves (+7)'],
    ['262004537', 'Mage Leather Gloves (+7) [537]'],
    ['262002007', 'Mage Linen Pants (+7)'],
    ['262002537', 'Mage Linen Pants (+7) [537]'],
    ['111110001', 'Mirage Dagger (+1)'],
    ['111210006', 'Shard (+6)'],
    ['111110048', 'Mirage Dagger (+8) [048]'],
    ['111110008', 'Mirage Dagger (+8) [008]'],
    ['156210001', 'Raptor (+1)'],
    ['246003003', 'Rogue Chitin Shell Helmet (+3)'],
    ['246004003', 'Rogue Chitin Shell Gauntlets (+3)'],
    ['246002003', 'Rogue Chitin Shell Pants (+3)'],
    ['246001003', 'Rogue Chitin Shell Pauldron (+3)'],
    ['246005003', 'Rogue Chitin Shell Boots (+3)'],
  ];
  // ===========================================

  const BASE = 'https://www.uskopazar.com';
  const SURUM = '4.24';
  // Güncelleme adresi (4.14): Tampermonkey buradan kendisi günceller; panel de yeni sürüm varsa düğme gösterir
  const GUNCEL_URL = 'https://raw.githubusercontent.com/burakturker61/usko-takip/main/uskopazar_takip.user.js';
  const TM = typeof GM_info !== 'undefined';        // Tampermonkey ile mi çalışıyor
  const K_LISTE = 'uskTakipListe', K_DURUM = 'uskTakipDurum', K_FIYAT = 'uskTakipFiyat',
    K_GECMIS = 'uskTakipGecmis', K_AYAR = 'uskTakipAyar', K_TG = 'uskTakipTelegram', K_PAZARIM = 'uskTakipPazarim', K_SONVERI = 'uskTakipSonVeri', K_TG_OFS = 'uskTakipTgOfs', K_ALARM = 'uskTakipAlarm';
  const GECMIS_MAX = 1000;
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  let WATCH = ls.get(K_LISTE, null) || VARSAYILAN_LISTE.slice();
  let AYAR = Object.assign({}, VARSAYILAN_AYAR, ls.get(K_AYAR, {}));
  AYAR.kanallar = (AYAR.kanallar || []).filter(k => KANALLAR[k]);
  if (!AYAR.kanallar.length) AYAR.kanallar = VARSAYILAN_AYAR.kanallar.slice();
  const state = ls.get(K_FIYAT, {});                 // id -> {rows, ver, t, firsat, detay}
  for (const k in state) if (state[k].t) state[k].t = new Date(state[k].t);
  let GECMIS = ls.get(K_GECMIS, []);
  const TG_VARSAYILAN = { token: '', chat: '', acik: false, dusuk: true, server: true, komut: true, alarm: true };
  let TG = Object.assign({}, TG_VARSAYILAN, ls.get(K_TG, {}));
  // --- Buy / Sell alarmı (4.18, 4.20): kullanıcının belirlediği item + fiyat (+ %).
  //   buy : Buy pazarında hedef ve ÜSTÜ alıcı çıkınca (elindekini satmak için). %5 → hedefin %5 altına kadar da (dahil).
  //   sell: Sell pazarında hedef ve ALTI satıcı çıkınca (almak için). %5 → hedefin %5 üstüne kadar da (dahil).
  // Ses + Chrome bildirimi + Telegram. Takip listesinde olmayan alarm itemleri de turda kontrol edilir (sadece Marj + gereken tarafın
  // ilanları; fırsat hesabı yapılmaz).
  // ALARM: [{ id, ad, yon: 'buy'|'sell', fiyat, oran, t }]
  let ALARM = ls.get(K_ALARM, []);
  ALARM.forEach(a => { if (a.yon !== 'sell') a.yon = 'buy'; a.oran = Math.min(100, Math.max(0, +a.oran || 0)); });   // 4.18 kayıtları
  const kaydetAlarm = () => ls.set(K_ALARM, ALARM);
  const ALARM_TAZELE_MS = 10 * 60000;          // alarm itemlerinin ilanları Marj değişmese de en az bu sıklıkla yeniden okunur
  // Sınır (dahil): buy 100m %5 → 95.000.000 ve üstü; sell 100m %5 → 105.000.000 ve altı
  const alarmSinir = a => (a.yon === 'sell' ? Math.floor(a.fiyat * (100 + (+a.oran || 0)) / 100 + 1e-6) : Math.ceil(a.fiyat * (100 - (+a.oran || 0)) / 100 - 1e-6));
  const alarmBul = (id, yon) => ALARM.find(a => a.id === id && (!yon || a.yon === yon));
  const alSt = a => (state[a.id] && state[a.id].alarmlar ? state[a.id].alarmlar[a.yon] : null);
  const oncelik = [];                          // yeni eklenen alarm itemleri: turu beklemeden önce kontrol edilir
  // "5m", "5,5m", "5kk", "500k", "500b", "5.000.000", "5000000" → sayı
  function fiyatOku(t) {
    const x = String(t || '').trim().toLowerCase().replace(/\s+/g, '');
    const m = x.match(/^(\d+(?:[.,]\d+)?)(m|kk|mil|milyon|k|b|bin)$/);
    if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * (/^(k|b|bin)$/.test(m[2]) ? 1e3 : 1e6));
    if (!/^[\d.,]+$/.test(x)) return null;
    const n = +x.replace(/[.,]/g, '');
    return n > 0 ? n : null;
  }
  let running = false, idx = 0, turSayisi = 0, audioCtx = null, timerToken = 0, basladi = Date.now();
  const ILAN = {};          // Fiyat ipucu için ilan önbelleği (sadece bellekte): 'id|mt' -> { t, list }
  let sonSorgu = 0;         // Son ilan sorgusunun zamanı (ipucu sorguları ana döngüye yapışmasın diye)

  const fmt = n => (n == null ? '-' : Number(Math.round(n)).toLocaleString('tr-TR'));
  const saat = d => (d ? new Date(d).toLocaleTimeString('tr-TR') : '');
  const net = buy => buy * (1 - VERGI);
  // Yüzde kâr: vergi sonrası eline geçen tutarın, ödediğin Sell fiyatına göre getirisi
  const yuzde = (sell, buy) => (sell ? (net(buy) - sell) / sell * 100 : null);
  const fmtY = p => (p == null ? '-' : (p < 0 ? '−%' : '%') + Math.abs(p).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const kisa = k => (k ? 'A' + k.replace('ATLAS', '') : '');          // ATLAS3 -> A3
  const uzun = k => (k ? 'Atlas ' + k.replace('ATLAS', '') : '');     // ATLAS3 -> Atlas 3
  const kaydetListe = () => ls.set(K_LISTE, WATCH);
  const kaydetFiyat = () => ls.set(K_FIYAT, state);
  const kaydetAyar = () => ls.set(K_AYAR, AYAR);
  const ayarAnahtar = () => AYAR.kanallar.slice().sort().join(',') + '|' + (AYAR.capraz ? 1 : 0) + '|' + (+AYAR.dusuk || 0);
  const dusukYuzde = () => Math.max(0, +AYAR.dusuk || 0);
  const serverYuzde = () => Math.max(0, +AYAR.server || 0);
  const minKarYuzde = () => Math.max(0, +AYAR.minKar || 0);
  const bildirimsiz = d => !!d && minKarYuzde() > 0 && yuzde(d.sell, d.buy) < minKarYuzde();   // 4.16: %X altı yeşil fırsat sessiz
  const SERVER_BASLIK = 'SELL PAZAR FARKLI SERVER FİYAT FARKI FAZLA';
  // Server fiyat farkı: en ucuz serverdeki fiyatın, diğer serverlerin en ucuzundan farkı (ucuz fiyata göre %)
  const serverFarkY = d => (d && d.ref ? (d.ref.price - d.sell) / d.sell * 100 : null);
  // Server fiyat farkı için yeniden satış metni (diğer serverdeki en ucuz satıcının fiyatıyla koyarsan)
  const ekE = k => uzun(k) + ({ ATLAS3: '\'e', ATLAS4: '\'e', ATLAS5: '\'e', ATLAS6: '\'ya' }[k] || '\'e');     // Atlas 4'e, Atlas 6'ya
  const ekDe = k => uzun(k) + ({ ATLAS3: '\'te', ATLAS4: '\'te', ATLAS5: '\'te', ATLAS6: '\'da' }[k] || '\'de'); // Atlas 4'te, Atlas 6'da
  function serverYsMetin(d, html) {
    const B = t => (html ? '<b>' + t + '</b>' : t);
    const r = d.ref; if (!r) return '';
    const kar = net(r.price) - d.sell;
    const R2 = t => (html ? '<b style="color:' + (kar > 0 ? '#4ade80' : '#f87171') + '">' + t + '</b>' : t);
    return kar > 0
      ? ekE(r.ch) + ' geçip bu itemi ' + B(fmt(r.price)) + ' fiyatla pazara koyarsan vergi sonrası ' + fmt(net(r.price)) + ' → ' +
        R2(fmt(kar) + ' (' + fmtY(yuzde(d.sell, r.price)) + ')') + ' kâr etmiş olursun.'
      : ekDe(r.ch) + ' ' + fmt(r.price) + ' fiyatla koyarsan vergi sonrası ' + R2(fmt(Math.abs(kar))) + ' zarar edersin. Minimum ' + B(fmt(basaBas(d.sell))) + ' fiyatla koyman tavsiye edilir.';
  }
  // Diğer serverlerin en ucuz sell listesi (Atlas 4: 2.000.000 (KaraSahin) ...)
  const serverDiger = (d, ayrac, html) => Object.keys(KANALLAR).filter(k => k !== d.sch).map(k => {
    const x = d.diger && d.diger[k];
    return uzun(k) + ': ' + (x ? (html ? '<b>' + fmt(x.price) + '</b>' : fmt(x.price)) + ' (' + (html ? esc(x.user) : x.user) + ')' : 'ilan yok');
  }).join(ayrac);
  // Yeniden satış: en ucuz itemi alıp, kendinden sonraki en ucuz satıcının fiyatıyla Sell pazarına koyarsan
  const ysat = d => (d && d.ik ? { fiyat: d.ik.price, ch: d.ik.ch, user: d.ik.user, net: net(d.ik.price), kar: net(d.ik.price) - d.sell, yz: yuzde(d.sell, d.ik.price) } : null);
  const ustYuzde = (sell, buy) => (buy ? (sell / buy - 1) * 100 : null);   // Sell, Buy'ın % kaç üstünde
  const ustAlt = (sell, buy) => { const p = ustYuzde(sell, buy); return 'Buy\'ın ' + fmtY(Math.abs(p)) + (p < 0 ? ' altında' : ' üstünde'); };
  const basaBas = sell => Math.ceil(sell / (1 - VERGI));   // vergi sonrası zarar etmeyeceğin en düşük satış fiyatı
  // Yeniden satış ve kanal ortalaması metni. html=true: panel için, false: Telegram için
  function ysMetin(d, html) {
    const e = t => (html ? esc(t) : t), B = t => (html ? '<b>' + t + '</b>' : t);
    const R = (t, iyi) => (html ? '<b style="color:' + (iyi ? '#4ade80' : '#f87171') + '">' + t + '</b>' : t);
    const y = ysat(d);
    let m;
    if (!y) m = 'Başka satıcı yok, referans fiyat bulunamadı.';
    else if (y.kar > 0) m = 'Bu itemi ' + B(fmt(y.fiyat)) + ' fiyatla pazara koyarsan vergi sonrası ' + fmt(y.net) + ' → ' +
      R(fmt(y.kar) + ' (' + fmtY(y.yz) + ')', true) + ' kâr etmiş olursun. (' + uzun(y.ch) + ', en düşük sell pazar Id: ' + e(y.user) + ')';
    else m = 'En düşük sell pazara göre koyarsan ' + R(fmt(Math.abs(y.kar)) + ' (' + fmtY(y.yz) + ')', false) + ' kadar zarar edersin. ' +
      'Minimum ' + B(fmt(basaBas(d.sell))) + ' fiyatla koyman tavsiye edilir. (' + uzun(y.ch) + ', en düşük sell pazar ' + fmt(y.fiyat) + ', Id: ' + e(y.user) + ')';
    let o = '';
    if (d.ort) o = '📊 Atlas ortalamaları (en düşük 2 sell):' + (html ? ' ' : '\n') + Object.keys(KANALLAR).map(k => {
      const v = d.ort[k]; return uzun(k) + ': ' + (v ? fmt(v.ort) + (v.n < 2 ? ' (tek ilan)' : '') : 'ilan yok');
    }).join(html ? ' · ' : '\n');
    return { m, o };
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // --- Zamanlayıcı: Web Worker üzerinden (Chrome arka plan sekmesini yavaşlatmasın diye) ---
  let worker = null, wSeq = 0; const wBekle = {};
  try {
    worker = new Worker(URL.createObjectURL(new Blob(
      ['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })));
    worker.onmessage = e => { const f = wBekle[e.data]; delete wBekle[e.data]; if (f) f(); };
  } catch (e) { worker = null; }
  const sleep = ms => new Promise(r => {
    if (!worker) return setTimeout(r, ms);
    const id = ++wSeq; wBekle[id] = r; worker.postMessage({ id, ms });
  });

  // --- Sitenin kanal başına "Son veri" saati (4.12) ---
  // Sitenin ana sayfasındaki sunucu düğmelerinde "Son veri: 8 saat önce (2026-12-16 22:41:57.200)" yazar.
  // 4.15: Site bu saatleri sayfa açılınca JavaScript ile bir kez yazar, sonra güncellemez; ham HTML'de de yoktur
  // ("Sunucu veri durumu alınamadı" yer tutucusu gelir). Bu yüzden 5 dk'da bir ana sayfa gizli bir çerçevede açılır,
  // sitenin kendi kodu saatleri yazınca okunur ve çerçeve kapatılır (tek sekmede; diğer sekmeler localStorage'dan okur).
  // Açık sayfadaki saatler sadece sayfa yeni açılmışken güvenilir sayılır. Son 12 dk'da taze okuma yoksa saatler
  // "doğrulanamadı" (gri) gösterilir ve kanal eski sayılmaz (Telegram mesajları yanlışlıkla bekletilmez).
  const SV_YENILE_MS = 5 * 60000;
  const SV_GUVEN_MS = 12 * 60000;                   // son taze okumadan bu kadar sonra saatlere güvenilmez
  const SV_SAYFA_TAZE_MS = 3 * 60000;               // açık sayfa bu kadar süre "yeni açılmış" sayılır
  const SV_SARI_DK = 15, SV_KIRMIZI_DK = 30;      // site normalde 0–4 dk'da bir günceller
  let SONVERI = ls.get(K_SONVERI, {});              // { ATLAS3: ms, ..., _t: okunma zamanı }
  function sonVeriAyikla(root) {
    const out = {};
    const re = /Son veri[^(]*\((\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/i;
    root.querySelectorAll('[title],[aria-label],[data-tippy-content],[data-title]').forEach(el => {
      const t = el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('data-tippy-content') || el.getAttribute('data-title') || '';
      const m = re.exec(t); if (!m) return;
      const kap = el.closest('button,a,[class*="server"]') || el.parentElement; if (!kap) return;
      const k = /ATLAS\s*([3-6])/i.exec(kap.textContent || ''); if (!k) return;
      out['ATLAS' + k[1]] = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();   // site saati = Türkiye saati
    });
    return out;
  }
  // taze: okunan saatler şu an sitede yazanlar mı (gizli çerçeve / yeni açılmış sayfa) — yoksa donmuş eski sayfa mı
  function sonVeriAl(yeni, taze) {
    if (!Object.keys(yeni).length) return false;
    let degisti = false;
    for (const k in yeni) if (!SONVERI[k] || yeni[k] > SONVERI[k]) { SONVERI[k] = yeni[k]; degisti = true; }
    SONVERI._t = Date.now(); if (taze) SONVERI._ok = Date.now();
    ls.set(K_SONVERI, SONVERI);
    return degisti;
  }
  const sayfaTaze = () => performance.now() < SV_SAYFA_TAZE_MS;
  const svGuncel = () => !!SONVERI._ok && Date.now() - SONVERI._ok < SV_GUVEN_MS;
  const svDk = k => (SONVERI[k] ? Math.max(0, Math.floor((Date.now() - SONVERI[k]) / 60000)) : null);
  const svSure = dk => (dk == null ? '?' : dk < 60 ? dk + ' dk' : Math.floor(dk / 60) + ' sa ' + (dk % 60) + ' dk');
  const svRenk = dk => (dk == null || !svGuncel() ? '#6b7280' : dk >= SV_KIRMIZI_DK ? '#f87171' : dk >= SV_SARI_DK ? '#fbbf24' : '#4ade80');
  const svEski = k => { const dk = svDk(k); return svGuncel() && dk != null && dk >= SV_KIRMIZI_DK; };
  const svSaat = k => { if (!SONVERI[k]) return '?'; const d = new Date(SONVERI[k]); const bugun = d.toDateString() === new Date().toDateString();
    return (bugun ? '' : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' }) + ' ') + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); };
  // Bir fırsatın dayandığı kanallar (4.13): veri eskiyse Telegram mesajı bekletilir
  const svDetayKanal = (d, tur) => [...new Set([d.sch, tur === 'server' ? d.ref && d.ref.ch : tur === 'firsat' ? d.bch : null].filter(Boolean))];
  const svDetayEski = (d, tur) => svDetayKanal(d, tur).filter(svEski);
  // Telegram için kanal son veri satırı
  const svTgSatir = k => kisa(k) + ' ' + svSaat(k) + ' — ' + (SONVERI[k] ? svSure(svDk(k)) + ' önce ' + (!svGuncel() ? '❔' : svEski(k) ? '⚠️' : svDk(k) >= SV_SARI_DK ? '🟡' : '✅') : 'bilinmiyor');
  const svUyariMetin = k => 'Site ' + uzun(k) + ' verisini ' + svSure(svDk(k)) + '\'dır güncellemiyor (son veri ' + svSaat(k) + '). Bu kanalın fiyatları eski olabilir.';

  // --- En iyi al-sat eşleşmesi (seçili kanallar içinde) ---
  // fiyatlar: { ATLAS3: {sell, buy}, ... }  ->  {sell, sch, buy, bch}
  function enIyi(fiyatlar) {
    const sec = AYAR.kanallar.filter(k => fiyatlar && fiyatlar[k]);
    let bs = null, bb = null;
    if (AYAR.capraz) {
      for (const k of sec) {
        const f = fiyatlar[k];
        if (f.sell != null && (!bs || f.sell < bs.p)) bs = { p: f.sell, k };
        if (f.buy != null && (!bb || f.buy > bb.p)) bb = { p: f.buy, k };
      }
    } else {
      let enIyiFark = null;
      for (const k of sec) {
        const f = fiyatlar[k];
        if (f.sell != null && f.buy != null) {
          const fark = net(f.buy) - f.sell;
          if (enIyiFark == null || fark > enIyiFark) { enIyiFark = fark; bs = { p: f.sell, k }; bb = { p: f.buy, k }; }
        }
      }
      if (!bs) for (const k of sec) { const f = fiyatlar[k]; if (f.sell != null && (!bs || f.sell < bs.p)) bs = { p: f.sell, k }; }
    }
    return { sell: bs ? bs.p : null, sch: bs ? bs.k : null, buy: bb ? bb.p : null, bch: bb ? bb.k : null };
  }

  // ---------------- Panel ----------------
  const box = document.createElement('div');
  box.id = 'uskTakipPanel';
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;width:640px;max-height:75vh;overflow:auto;' +
    'background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:10px;font:12px Segoe UI,Arial,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.5)';
  const btn = 'border:0;border-radius:6px;padding:4px 10px;cursor:pointer;color:#fff;white-space:nowrap';
  const kanalCheck = Object.keys(KANALLAR).map(k =>
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" class="uskKanal" value="' + k + '">' + uzun(k) + '</label>').join('');
  box.innerHTML =
    '<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:#1f2937;border-radius:10px 10px 0 0;position:sticky;top:0;z-index:1">' +
    '<b style="flex:1;white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis">Atlas Fırsat Takibi <span id="uskBaslikEk" style="color:#9ca3af;font-weight:400">(vergi %' + (VERGI * 100) + ' dahil)</span>' +
    '<span id="uskMiniOzet" style="display:none;margin-left:8px;font-weight:400"></span></b>' +
    '<button id="uskSes" title="Sesi aç/kapat" style="' + btn + ';background:#374151">🔊</button>' +
    '<button id="uskTgBtn" style="' + btn + ';background:#0284c7">Telegram</button>' +
    '<button id="uskGecmisBtn" style="' + btn + ';background:#7c3aed">Geçmiş</button>' +
    '<button id="uskPazarimBtn" style="' + btn + ';background:#b45309" title="Kendi karakterinin Sell/Buy pazarını göster">Pazarım</button>' +
    '<button id="uskAlarmBtn" style="' + btn + ';background:#0f766e" title="Buy / Sell alarmı: belirlediğin fiyata alan ya da satan çıkınca haber verir">🔔</button>' +
    '<button id="uskBasla" style="' + btn + ';background:#16a34a">Başlat</button>' +
    '<button id="uskYeniSurum" style="' + btn + ';background:#db2777;display:none" title="Yeni sürüm var. Tıklayınca Tampermonkey güncelleme sayfası açılır, Güncelle\'ye bas">🔄</button>' +
    '<button id="uskKucult" title="Paneli küçült / büyüt" style="' + btn + ';background:#374151">_</button></div>' +
    '<div id="uskIcerik">' +
    '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:6px 10px;background:#0b1220;border-bottom:1px solid #1f2937">' +
    '<span style="color:#9ca3af">Kanallar:</span>' + kanalCheck +
    '<button id="uskHepsi" style="' + btn + ';background:#374151;padding:2px 8px">Hepsi</button>' +
    '<label style="display:inline-flex;align-items:center;gap:3px" title="Sell fiyatı Buy fiyatının en fazla bu kadar üstündeyse sarı düşük fırsat uyarısı verir. 0 = kapalı">' +
    'Düşük fırsat: Buy +<input id="uskDusuk" type="number" min="0" max="100" style="width:42px;background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:4px;padding:1px 3px">%</label>' +
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer" title="Kapalıyken sarı düşük fırsatlar sadece panelde görünür; ses çalmaz, Chrome bildirimi gelmez">' +
    '<input type="checkbox" id="uskDusukUyari">Sarıda ses/bildirim</label>' +
    '<label style="display:inline-flex;align-items:center;gap:3px" title="Yeşil fırsatın kâr oranı bu yüzdenin altındaysa ses, Chrome bildirimi ve Telegram mesajı gelmez; fırsat sadece panelde görünür. 0 = sınır yok">' +
    'Bildirim için min kâr: %<input id="uskMinKar" type="number" min="0" max="1000" step="0.5" style="width:42px;background:#111827;color:#e5e7eb;border:1px solid #16a34a;border-radius:4px;padding:1px 3px"></label>' +
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;margin-left:auto" title="Açıksa bir kanaldan alıp başka kanalda satmayı da fırsat sayar">' +
    '<input type="checkbox" id="uskCapraz">Kanal değiştirerek al-sat</label></div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:6px 10px;background:#0b1a33;border-bottom:1px solid #1e3a8a">' +
    '<label style="display:inline-flex;align-items:center;gap:3px" title="4 Atlas serverinin Sell pazarına bakar. En ucuz serverdeki fiyat, diğer serverlerin en ucuzundan bu kadar düşükse mavi uyarı verir. Fark ucuz fiyata göre: %60 yazarsan 1.000.000\'a karşı diğer serverlerde en az 1.600.000 olmalı. Ucuz serverin dışında en az 2 serverde daha Sell ilanı yoksa uyarı verilmez (yemleme koruması). 0 = kapalı">' +
    'Server fiyat farkı: diğer serverler en az +<input id="uskServer" type="number" min="0" max="1000" style="width:48px;background:#111827;color:#e5e7eb;border:1px solid #3b82f6;border-radius:4px;padding:1px 3px">% pahalıysa</label>' +
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer" title="Kapalıyken mavi uyarılar sadece panelde görünür; ses çalmaz, Chrome bildirimi gelmez">' +
    '<input type="checkbox" id="uskServerUyari">Mavide ses/bildirim</label></div>' +
    '<div id="uskSonVeri" style="padding:4px 10px;background:#0b1220;border-bottom:1px solid #1f2937;color:#9ca3af"></div>' +
    '<div id="uskDurum" style="padding:6px 10px;color:#9ca3af">Durdu.</div>' +
    '<div id="uskUyari" style="padding:0 10px;color:#fbbf24"></div>' +
    '<div id="uskFirsat" style="padding:0 10px"></div>' +
    '<div id="uskTg" style="display:none;padding:8px 10px;border-top:1px solid #374151;border-bottom:1px solid #374151">' +
    '<b>Telegram bildirimi</b>' +
    '<div style="display:flex;gap:6px;margin-top:6px"><input id="uskTgToken" type="password" placeholder="Bot token (BotFather\'dan)" style="flex:1;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px"></div>' +
    '<div style="display:flex;gap:6px;margin-top:6px;align-items:center"><input id="uskTgChat" placeholder="Chat ID" style="width:160px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<button id="uskTgBul" style="' + btn + ';background:#374151">Chat ID bul</button>' +
    '<button id="uskTgTest" style="' + btn + ';background:#0284c7">Test mesajı gönder</button></div>' +
    '<label style="display:flex;align-items:center;gap:4px;margin-top:6px;cursor:pointer"><input type="checkbox" id="uskTgAcik">Fırsatları Telegram\'a gönder</label>' +
    '<label style="display:flex;align-items:center;gap:4px;margin-top:4px;cursor:pointer"><input type="checkbox" id="uskTgDusuk">Düşük fırsatları da gönder (🟡)</label>' +
    '<label style="display:flex;align-items:center;gap:4px;margin-top:4px;cursor:pointer"><input type="checkbox" id="uskTgServer">Server fiyat farkı uyarılarını da gönder (🔵)</label>' +
    '<label style="display:flex;align-items:center;gap:4px;margin-top:4px;cursor:pointer" title="Buy/Sell alarmı eşleşince Telegram\'a yazar (yukarıdaki Fırsatları gönder kutusundan bağımsız). Telegram\'dan /alarmbuy iron bow +7 100m ya da /alarmsell iron bow +7 100m %5 ile kurulur, /alarm ile liste, /alarmsil 1 ile silinir">' +
    '<input type="checkbox" id="uskTgAlarm">Alarmları gönder (🔔 Buy / 🛒 Sell) — Telegram\'dan /alarmbuy, /alarmsell ile kur</label>' +
    '<label style="display:flex;align-items:center;gap:4px;margin-top:4px;cursor:pointer" title="Bota bir kullanıcı adı ya da parçası yazınca (ör. caraxes ya da /caraxes) o kullanıcının açık pazarını gönderir; birden fazla kişi eşleşirse ad listesi gelir. Her yeni arama siteye 2 sorgu atar; aynı arama 1 dk içinde tekrarlanırsa siteye sorulmaz. Sadece uskopazar sekmesi açıkken çalışır">' +
    '<input type="checkbox" id="uskTgKomut">Telegram\'dan pazar sorgusu (ad ya da parçası yaz → pazarını gönderir)</label>' +
    '<div id="uskTgKomutDurum" style="margin-top:2px;color:#6b7280"></div>' +
    '<div id="uskTgDurum" style="margin-top:4px;color:#9ca3af"></div></div>' +
    '<div id="uskGecmis" style="display:none;padding:6px 10px;border-top:1px solid #374151;border-bottom:1px solid #374151">' +
    '<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px"><b style="flex:1">Fırsat geçmişi</b>' +
    '<button id="uskCsv" style="' + btn + ';background:#2563eb">CSV indir</button>' +
    '<button id="uskGecmisSil" style="' + btn + ';background:#4b5563">Temizle</button></div>' +
    '<table id="uskGecmisTablo" style="width:100%;border-collapse:collapse"></table></div>' +
    '<div id="uskPazarim" style="display:none;padding:6px 10px;border-top:1px solid #92400e;border-bottom:1px solid #92400e;background:#1c1408">' +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><b style="margin-right:4px">Pazarım</b>' +
    '<input id="uskPzAd" placeholder="Karakter adı ya da parçası (ör. carax)" style="width:170px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<button id="uskPzKontrol" style="' + btn + ';background:#b45309">Kontrol et</button>' +
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer" title="Açıkken pazarın 5 dakikada bir kontrol edilir (her kontrol 1–2 sorgu)">' +
    '<input type="checkbox" id="uskPzOto">5 dk\'da bir otomatik</label>' +
    '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer" title="Pazarından bir item eksilince (satıldı) ses + Chrome bildirimi; Telegram açıksa oraya da yazar">' +
    '<input type="checkbox" id="uskPzBildir">Satılınca haber ver</label></div>' +
    '<div id="uskPzDurum" style="margin-top:6px;color:#9ca3af">Karakter adını yazıp "Kontrol et"e bas.</div>' +
    '<table id="uskPzTablo" style="width:100%;border-collapse:collapse;margin-top:4px;color:#e5e7eb;font:inherit"></table>' +
    '<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #5b4314">' +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><b style="margin-right:4px">👥 Başka kişinin satışları</b>' +
    '<input id="uskPzEkAd" placeholder="Karakter adı ya da parçası" style="width:160px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<input id="uskPzEkChat" placeholder="Telegram Chat ID (boş: grup)" title="Boş bırakırsan bildirim Telegram ayarlarındaki sohbete (grubunuza) gider. Özelden almak için o kişi bota özelden /start yazsın, sonra Bul\'a bas" style="width:170px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<button id="uskPzEkBul" style="' + btn + ';background:#374151" title="O kişi bota özelden /start yazdıktan sonra bas: Chat ID\'sini doldurur">Bul</button>' +
    '<button id="uskPzEkEkle" style="' + btn + ';background:#b45309">Ekle</button></div>' +
    '<div id="uskPzEkSonuc" style="margin-top:4px;color:#9ca3af"></div>' +
    '<table id="uskPzEkTablo" style="width:100%;border-collapse:collapse;margin-top:2px;color:#e5e7eb;font:inherit"></table></div>' +
    '<div id="uskPzGecmis" style="margin-top:6px"></div></div>' +
    '<div id="uskAlarm" style="display:none;padding:6px 10px;border-top:1px solid #0f766e;border-bottom:1px solid #0f766e;background:#062421">' +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><b style="margin-right:4px">🔔 Alarm</b>' +
    '<select id="uskAlYon" title="Buy: elindeki itemi satmak için, Buy pazarında hedef ve üstüne alan çıkınca. Sell: aradığın itemi almak için, Sell pazarında hedef ve altına satan çıkınca" style="background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px;border-color:#14b8a6">' +
    '<option value="buy">Buy (satacağım)</option><option value="sell">Sell (alacağım)</option></select>' +
    '<input id="uskAlAd" placeholder="Item adı (ör. iron bow) veya kodu" style="flex:1;min-width:130px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<input id="uskAlArti" placeholder="+" type="number" min="0" max="10" style="width:44px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<input id="uskAlFiyat" placeholder="Fiyat (ör. 100m)" style="width:100px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<label style="display:inline-flex;align-items:center;gap:3px" title="Boş ya da 0: Buy\'da hedef ve üstü, Sell\'de hedef ve altı. %5 yazarsan: Buy 100m → 95m ve üstü; Sell 100m → 105m ve altı (sınır dahil)">' +
    '%<input id="uskAlOran" type="number" min="0" max="100" step="0.5" placeholder="0" style="width:46px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px"></label>' +
    '<button id="uskAlEkle" style="' + btn + ';background:#0f766e">Alarm kur</button></div>' +
    '<div id="uskAlSonuc" style="margin-top:4px;color:#9ca3af"></div>' +
    '<table id="uskAlTablo" style="width:100%;border-collapse:collapse;margin-top:4px;color:#e5e7eb;font:inherit"></table>' +
    '<div style="margin-top:4px;color:#6b7280"><b style="color:#2dd4bf">Buy</b>: elindeki itemi satmak için; Buy pazarında hedef ve üstüne alan çıkınca (%5 → hedefin %5 altına kadar da). <b style="color:#fb7185">Sell</b>: aradığın itemi almak için; Sell pazarında hedef ve altına satan çıkınca (%5 → hedefin %5 üstüne kadar da). Seçili kanallara bakılır, 0,0 lokasyonlu ilanlar sayılmaz. Takip listesinde olmayan itemler de turda kontrol edilir. Takip çalışırken (Başlat) çalışır. Telegram\'dan: /alarmbuy iron bow +7 100m · /alarmsell iron bow +7 100m %5</div></div>' +
    '<div id="uskGovde">' +
    '<div style="display:flex;gap:6px;padding:6px 10px;align-items:center">' +
    '<input id="uskAd" placeholder="Item adı (ör. Iron Bow) veya item kodu" style="flex:1;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<input id="uskArti" placeholder="+" type="number" min="0" max="10" style="width:50px;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:6px;padding:4px 6px">' +
    '<button id="uskEkle" style="' + btn + ';background:#2563eb">Ekle</button></div>' +
    '<div id="uskEkleSonuc" style="padding:0 10px 4px;color:#9ca3af"></div>' +
    '<table id="uskTablo" style="width:100%;border-collapse:collapse"></table>' +
    '<div style="padding:6px 10px;color:#6b7280">Net = Buy × ' + (1 - VERGI).toFixed(2) + '. Fark = Net − Sell. Sell min / Buy max 0,0 lokasyonlu ilanlar ayıklanmış fiyattır. Fiyatın yanındaki A3/A4… hangi kanalda olduğunu gösterir. Fiyatın üstüne gelince satıcıyı ve koordinatı gösterir. Mavi satır: Sell pazarda bir serverdeki fiyat diğer serverlerden çok ucuz (en az 2 başka serverde de Sell ilanı olmalı). Lokasyonu 0,0 olan ilanlar sayılmaz.' +
    (TM ? ' Sayfa ' + YENILEME_DK + ' dk\'da bir yenilenip kaldığı yerden devam eder.' : ' (Elle eklendi: sayfa yenilenirse durur.)') + '</div></div></div>';
  document.body.appendChild(box);
  const $ = id => box.querySelector('#' + id);
  // Küçültme: sadece başlık çubuğu kalır (fırsatlar, kanallar, tablolar hepsi gizlenir). Durum sayfa yenilense de korunur.
  const K_KUCUK = 'uskTakipKucuk';
  let kucuk = ls.get(K_KUCUK, false) === true;
  function kucukUygula() {
    $('uskIcerik').style.display = kucuk ? 'none' : '';
    ['uskBaslikEk', 'uskTgBtn', 'uskGecmisBtn', 'uskPazarimBtn', 'uskAlarmBtn'].forEach(i => { $(i).style.display = kucuk ? 'none' : ''; });
    $('uskMiniOzet').style.display = kucuk ? '' : 'none';
    box.style.width = kucuk ? 'auto' : '640px';
    box.style.overflow = kucuk ? 'hidden' : 'auto';
    box.firstElementChild.style.borderRadius = kucuk ? '10px' : '10px 10px 0 0';
    $('uskKucult').textContent = kucuk ? '▢' : '_';
    $('uskKucult').title = kucuk ? 'Paneli büyüt' : 'Paneli küçült';
  }
  $('uskKucult').onclick = () => { kucuk = !kucuk; ls.set(K_KUCUK, kucuk); kucukUygula(); };
  kucukUygula();
  $('uskBasla').onclick = () => { sesAc(); running ? stop() : start(); };
  box.addEventListener('click', sesAc);
  $('uskEkle').onclick = ekle;
  $('uskAd').addEventListener('keydown', e => { if (e.key === 'Enter') ekle(); });
  $('uskTablo').addEventListener('click', e => {
    const id = e.target && e.target.getAttribute('data-sil'); if (!id) return;
    WATCH = WATCH.filter(([i]) => i !== id); delete state[id];
    if (idx >= WATCH.length) idx = 0;
    kaydetListe(); kaydetFiyat(); render();
  });

  // --- Fiyat ipucu: Sell/Buy rakamının üstüne gelince satıcı (alıcı) ve koordinat ---
  // Doğrulanmış (yeşil/sarı) satırlarda bilgi zaten var, sorgu atılmaz. Diğerlerinde ilanlar
  // imleç rakamda kalınca tek sorguyla çekilir ve 90 sn önbellekte tutulur.
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;z-index:2147483647;display:none;pointer-events:none;max-width:420px;background:#0b1220;color:#e5e7eb;' +
    'border:1px solid #4b5563;border-radius:8px;padding:6px 9px;font:12px Segoe UI,Arial,sans-serif;line-height:1.5;box-shadow:0 6px 18px rgba(0,0,0,.6)';
  document.body.appendChild(tip);
  const TIP_TAZE_MS = 90000;     // ipucu için çekilen ilanlar bu süre boyunca tekrar sorgulanmaz
  const TIP_ARA_MS = 2000;       // ipucu sorgusu, son ilan sorgusundan en az bu kadar sonra atılır
  const TIP_GECIKME_MS = 300;    // imleç rakamın üstünde bu kadar kalınca açılır (geçerken sorgu atılmasın)
  let tipKey = null, tipZaman = null, tipX = 0, tipY = 0, tipKuyruk = Promise.resolve();
  const tipYukleniyor = {}, tipHata = {};

  function tipIcerik(key) {
    const [id, mtS] = key.split('|'); const mt = +mtS;
    const s = state[id] || {}; const g = gosterilen(s);
    const fiyat = mt ? g.buy : g.sell, ch = mt ? g.bch : g.sch;
    if (fiyat == null) return null;
    const ad = (WATCH.find(w => w[0] === id) || [id, id])[1];
    const satir = (x, vurgu) => '<div style="white-space:nowrap;' + (x.sifir ? 'color:#6b7280;' : '') +
      (vurgu ? 'font-weight:700;' + (x.sifir ? '' : 'color:#fde68a;') : '') + '">' +
      (vurgu ? '▶ ' : '<span style="visibility:hidden">▶ </span>') + fmt(x.price) + ' <span style="color:#60a5fa">' + kisa(x.ch) + '</span> — ' +
      esc(x.user) + ' @ <b>' + x.loc + '</b>' + (x.sifir ? ' (0,0 – sayılmaz)' : '') + '</div>';
    let h = '<div style="margin-bottom:4px"><b>' + esc(ad) + '</b> <span style="color:#9ca3af">— ' + (mt ? 'Buy pazarı (alıcılar)' : 'Sell pazarı (satıcılar)') + '</span></div>';
    const dogru = s.ver && s.ver.anahtar === ayarAnahtar() && s.vb ? (mt ? s.vb.bb : s.vb.bs) : null;
    const c = ILAN[key], simdi = Date.now();
    const taze = c && simdi - c.t <= TIP_TAZE_MS;
    const esler = x => x.price === fiyat && x.ch === ch && (!dogru || x.user === dogru.user);
    let cek = false, saatT = c ? c.t : null;
    if (c && (taze || !dogru)) {
      const list = c.list.filter(x => AYAR.kanallar.includes(x.ch))
        .filter((x, i, a) => a.findIndex(y => y.user === x.user && y.price === x.price && y.ch === x.ch && y.loc === x.loc) === i)   // sitenin tekrar eden satırları
        .sort((p, q) => (mt ? q.price - p.price : p.price - q.price));
      const goster = list.filter((x, i) => i < 5 || esler(x)).slice(0, 8);
      const eslesme = list.some(esler);
      if (!dogru && (!taze || (!eslesme && c.t < +(s.t || 0)))) cek = true;
      h += goster.length ? goster.map(x => satir(x, esler(x))).join('') : '<div style="color:#9ca3af">Seçili kanallarda ilan yok.</div>';
      if (eslesme && list.filter(esler).every(x => x.sifir)) {
        const gecerli = list.find(x => !x.sifir);
        h += '<div style="color:#fbbf24;margin-top:3px">Tablodaki fiyat 0,0 lokasyonlu ilana ait, sayılmaz.' +
          (gecerli ? ' Geçerli en iyi: ' + fmt(gecerli.price) + ' ' + kisa(gecerli.ch) + ' — ' + esc(gecerli.user) + ' @ ' + gecerli.loc : '') + '</div>';
      }
      if (!eslesme && !cek) h += '<div style="color:#fbbf24;margin-top:3px">Tablodaki ' + fmt(fiyat) + ' ' + kisa(ch) + ' fiyatlı ilan artık yok, fiyat değişmiş olabilir.</div>';
      if (list.length > goster.length) h += '<div style="color:#6b7280">… ve ' + (list.length - goster.length) + ' ilan daha</div>';
    } else if (dogru) {
      h += satir(dogru, true); saatT = s.t;
    } else cek = true;
    const hata = tipHata[key];
    if (cek && hata && simdi - hata.t < 30000) { cek = false; h += '<div style="color:#f87171;margin-top:3px">Satıcı bilgisi alınamadı: ' + esc(hata.msg) + '</div>'; }
    else if (cek) h += '<div style="color:#9ca3af;margin-top:3px">' + (c ? 'Güncelleniyor…' : 'Satıcı bilgisi alınıyor…') + '</div>';
    if (saatT && !cek) h += '<div style="color:#6b7280;margin-top:3px">Bilgi saati: ' + saat(saatT) + '</div>';
    return { html: h, cek };
  }
  function tipKonum() {
    const w = tip.offsetWidth, hh = tip.offsetHeight, m = 14;
    let x = tipX + m, y = tipY + m;
    if (x + w > innerWidth - 4) x = tipX - w - m;
    if (y + hh > innerHeight - 4) y = tipY - hh - m;
    tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
  }
  function tipCek(key) {
    if (tipYukleniyor[key]) return;
    tipYukleniyor[key] = true;
    tipKuyruk = tipKuyruk.then(async () => {
      if (tipKey !== key) return;                                        // imleç gitti: sorgu atma
      const bekle = TIP_ARA_MS - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
      if (tipKey !== key) return;
      const [id, mt] = key.split('|');
      try { ILAN[key] = { t: Date.now(), list: await ilanlar(id, +mt, true) }; delete tipHata[key]; }
      catch (e) { tipHata[key] = { t: Date.now(), msg: e.message }; }
    }).catch(() => {}).then(() => { delete tipYukleniyor[key]; if (tipKey === key) tipGoster(); });
  }
  function tipGoster() {
    if (!tipKey) return;
    const r = tipIcerik(tipKey);
    if (!r) { tipGizle(); return; }
    tip.innerHTML = r.html; tip.style.display = ''; tipKonum();
    if (r.cek) tipCek(tipKey);
  }
  function tipGizle() { tipKey = null; clearTimeout(tipZaman); tip.style.display = 'none'; }
  function tipYenile() {                                                 // tablo yenilenince açık ipucunu da güncelle
    if (!tipKey || tip.style.display === 'none') return;
    const r = tipIcerik(tipKey); if (!r) { tipGizle(); return; }
    tip.innerHTML = r.html; tipKonum();
  }
  $('uskTablo').addEventListener('mousemove', e => {
    tipX = e.clientX; tipY = e.clientY;
    const td = e.target.closest && e.target.closest('[data-tip]');
    const key = td ? td.getAttribute('data-tip') : null;
    if (key !== tipKey) {
      tipGizle();
      if (key) { tipKey = key; tipZaman = setTimeout(tipGoster, TIP_GECIKME_MS); }
    } else if (key && tip.style.display !== 'none') tipKonum();
  });
  // İmlecin şu an hangi fiyatın üstünde olduğunu ekrandan bul. Tablo her kontrolde yeniden çizildiği ve
  // panelin kaydırma konumu kendiliğinden oynayabildiği için ipucu olaylara değil buna göre kapanır:
  // imleç aynı fiyattaysa açık kalır, başka fiyata geçtiyse ona geçer, fiyattan çıktıysa kapanır.
  function imlecAltindaki() {
    if (!document.elementFromPoint) return tipKey;
    const el = document.elementFromPoint(tipX, tipY);
    const td = el && el.closest && el.closest('[data-tip]');
    return td && $('uskTablo').contains(td) ? td.getAttribute('data-tip') : null;
  }
  function tipKontrol() {
    if (!tipKey) return;
    const key = imlecAltindaki();
    if (key === tipKey) { tipYenile(); return; }
    tipGizle();
    if (key) { tipKey = key; tipZaman = setTimeout(tipGoster, TIP_GECIKME_MS); }
  }
  $('uskTablo').addEventListener('mouseleave', e => {
    tipX = e.clientX; tipY = e.clientY;
    if (!imlecAltindaki()) tipGizle();                                     // gerçekten tablodan çıktıysa kapat
  });
  box.addEventListener('scroll', () => requestAnimationFrame(tipKontrol));
  window.addEventListener('blur', tipGizle);                               // başka pencereye geçince kapat

  // --- Kanal seçimi ---
  function ayarGoster() {
    box.querySelectorAll('.uskKanal').forEach(c => { c.checked = AYAR.kanallar.includes(c.value); });
    $('uskCapraz').checked = !!AYAR.capraz;
    $('uskDusuk').value = dusukYuzde();
    $('uskDusukUyari').checked = !!AYAR.dusukUyari;
    $('uskMinKar').value = minKarYuzde();
    $('uskServer').value = serverYuzde();
    $('uskServerUyari').checked = AYAR.serverUyari !== false;
    $('uskSes').textContent = AYAR.ses === false ? '🔇' : '🔊';
    $('uskSes').title = AYAR.ses === false ? 'Ses kapalı (bildirimler gelmeye devam eder). Açmak için tıkla.' : 'Ses açık. Kapatmak için tıkla.';
    $('uskCapraz').disabled = AYAR.kanallar.length < 2;
    $('uskCapraz').parentElement.style.opacity = AYAR.kanallar.length < 2 ? .4 : 1;
  }
  function ayarDegisti() {
    kaydetAyar(); ayarGoster();
    // Eski kanal seçimine göre bulunan fırsatlar geçersiz: sonraki kontrolde yeniden hesaplanır
    for (const k in state) { Object.assign(state[k], { firsat: false, tur: null, detay: null, detayTur: null, ver: null, kaynak: null, vb: null, skaynak: null, sv: null }); }
    kaydetFiyat(); render();
  }
  box.querySelectorAll('.uskKanal').forEach(c => c.addEventListener('change', () => {
    const sec = [...box.querySelectorAll('.uskKanal')].filter(x => x.checked).map(x => x.value);
    if (!sec.length) { c.checked = true; return; }          // en az bir kanal seçili kalmalı
    AYAR.kanallar = sec; ayarDegisti();
  }));
  $('uskHepsi').onclick = () => { AYAR.kanallar = Object.keys(KANALLAR); ayarDegisti(); };
  $('uskCapraz').onchange = () => { AYAR.capraz = $('uskCapraz').checked; ayarDegisti(); };
  $('uskSes').onclick = () => { AYAR.ses = AYAR.ses === false; kaydetAyar(); ayarGoster(); uyariGuncelle(); };
  $('uskDusukUyari').onchange = () => { AYAR.dusukUyari = $('uskDusukUyari').checked; kaydetAyar(); };
  $('uskMinKar').onchange = () => { AYAR.minKar = Math.min(1000, Math.max(0, +String($('uskMinKar').value).replace(',', '.') || 0)); kaydetAyar(); ayarGoster(); render(); };   // sadece bildirimi etkiler, fırsatları sıfırlamaz
  $('uskDusuk').onchange = () => { AYAR.dusuk = Math.min(100, Math.max(0, +$('uskDusuk').value || 0)); ayarDegisti(); };
  $('uskServerUyari').onchange = () => { AYAR.serverUyari = $('uskServerUyari').checked; kaydetAyar(); };
  $('uskServer').onchange = () => { AYAR.server = Math.min(1000, Math.max(0, Math.round(+$('uskServer').value || 0))); ayarDegisti(); };

  function sesAc() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {}
    try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
    uyariGuncelle();
  }
  function uyariGuncelle() {
    const sesKapali = !audioCtx || audioCtx.state !== 'running';
    const bildirim = typeof Notification !== 'undefined' && Notification.permission === 'granted';
    $('uskUyari').textContent = (running && AYAR.ses !== false && sesKapali && !bildirim)
      ? 'Ses kapalı: sesli uyarı için panelde herhangi bir yere bir kez tıkla (ya da bildirimlere izin ver).' : '';
  }

  // Tabloda gösterilecek değer: doğrulanmış (0,0 ayıklanmış) varsa o, yoksa Marj özeti
  function gosterilen(s) {
    if (s.ver && s.ver.anahtar === ayarAnahtar()) return s.ver;
    if (s.rows) return enIyi(s.rows);
    return {};
  }

  function ysatHtml(d) {
    const t = ysMetin(d, true);
    return '<div style="margin-top:3px;color:#c4b5fd">💼 Yeniden satış: ' + t.m + '</div>' +
      (t.o ? '<div style="margin-top:2px;color:#93c5fd">' + t.o + '</div>' : '');
  }

  function render() {
    const kk = k => (!k ? '' : svEski(k)
      ? ' <span style="color:#f87171;font-size:11px" title="' + svUyariMetin(k) + '">' + kisa(k) + '⚠</span>'
      : ' <span style="color:#60a5fa;font-size:11px">' + kisa(k) + '</span>');
    svRender();
    let h = '<tr style="color:#9ca3af;text-align:right"><th style="text-align:left;padding:4px 10px">Item</th><th>Sell min</th><th>Buy max</th><th>Net (−%' + (VERGI * 100) + ')</th><th>Fark</th><th>Kâr %</th><th>Saat</th><th></th></tr>';
    for (const [id, ad] of WATCH) {
      const s = state[id] || {};
      const g = gosterilen(s);
      const fark = (g.sell != null && g.buy != null) ? net(g.buy) - g.sell : null;
      const yz = fark != null ? yuzde(g.sell, g.buy) : null;
      const renk = s.tur === 'firsat' ? 'background:#14532d;color:#bbf7d0;font-weight:700'
        : s.tur === 'server' ? 'background:#0c1e3e;color:#bfdbfe;font-weight:600'
        : s.tur === 'dusuk' ? 'background:#3b2a06;color:#fde68a' : '';
      h += '<tr style="border-top:1px solid #1f2937;text-align:right;' + renk + '">' +
        '<td style="text-align:left;padding:3px 10px" title="' + id + '">' + esc(ad) + '</td>' +
        '<td style="white-space:nowrap' + (g.sell != null ? ';cursor:help" data-tip="' + id + '|0' : '') + '">' + fmt(g.sell) + (g.sell != null ? kk(g.sch) : '') + '</td>' +
        '<td style="white-space:nowrap' + (g.buy != null ? ';cursor:help" data-tip="' + id + '|1' : '') + '">' + fmt(g.buy) + (g.buy != null ? kk(g.bch) : '') + '</td>' +
        '<td>' + (g.buy != null ? fmt(net(g.buy)) : '-') + '</td>' +
        '<td style="color:' + (fark > 0 ? '#4ade80' : '#9ca3af') + '">' + fmt(fark) + '</td>' +
        '<td style="color:' + (fark > 0 ? '#4ade80' : '#9ca3af') + '">' + fmtY(yz) + '</td>' +
        '<td style="color:#6b7280">' + saat(s.t) + '</td>' +
        '<td style="padding-right:8px"><span data-sil="' + id + '" title="Listeden çıkar" style="cursor:pointer;color:#f87171">×</span></td></tr>';
    }
    $('uskTablo').innerHTML = h;
    tipKontrol();
    const f = WATCH.filter(([id]) => state[id] && state[id].tur === 'firsat' && state[id].detay);
    const dl = WATCH.filter(([id]) => state[id] && state[id].tur === 'dusuk' && state[id].detay);
    const sv = WATCH.filter(([id]) => state[id] && state[id].tur === 'server' && state[id].detay);
    const al = alarmAcik();
    renderAlarm();
    // Küçükken başlıkta kısa özet: kaç fırsat açık
    $('uskMiniOzet').innerHTML = (f.length || sv.length || dl.length || al.length)
      ? (al.length ? '<span style="color:#5eead4" title="Eşleşen alarm">🔔 ' + al.length + '</span> ' : '') +
        (f.length ? '<span style="color:#4ade80" title="Fırsat">🟢 ' + f.length + '</span> ' : '') +
        (sv.length ? '<span style="color:#60a5fa" title="Server fiyat farkı">🔵 ' + sv.length + '</span> ' : '') +
        (dl.length ? '<span style="color:#fbbf24" title="Düşük fırsat">🟡 ' + dl.length + '</span>' : '')
      : '<span style="color:#6b7280">fırsat yok</span>';
    const eskiKanal = Object.keys(KANALLAR).filter(svEski);
    if (eskiKanal.length) $('uskMiniOzet').innerHTML += ' <span style="color:#f87171" title="' + eskiKanal.map(svUyariMetin).join('\n') + '">⚠ ' +
      eskiKanal.map(k => kisa(k) + ' ' + svSure(svDk(k)).replace(/ \d+ dk$/, '')).join(', ') + '</span>';
    $('uskFirsat').innerHTML = al.map(a => {
      const x = alSt(a), b = x.es[0], sell = a.yon === 'sell';
      return '<div style="margin:6px 0;padding:8px;border-radius:8px;background:' + (sell ? '#3b0a1e;border:1px solid #f43f5e' : '#042f2e;border:1px solid #14b8a6') + '">' +
        '<b style="color:' + (sell ? '#fda4af' : '#5eead4') + '">' + YON_IKON[a.yon] + ' ' + YON_AD[a.yon] + ' ALARM: ' + esc(a.ad) + '</b> — ' + alarmAralik(a) + '<br>' +
        (sell ? 'AL (' + uzun(b.ch) + ', Sell pazarı): ' : 'SAT (' + uzun(b.ch) + ', Buy pazarı): ') + '<b>' + esc(b.user) + '</b> @ ' + b.loc + ' — <b>' + fmt(b.price) + '</b> (' + hedefFark(b.price, a) + ')' +
        (sell ? '' : ' → vergi sonrası ' + fmt(net(b.price))) +
        (svEski(b.ch) ? '<div style="color:#f87171">⚠ ' + svUyariMetin(b.ch) + '</div>' : '') +
        (x.n > 1 ? '<div style="margin-top:2px;color:' + (sell ? '#fecdd3' : '#99f6e4') + '">Diğer eşleşen: ' + x.es.slice(1).map(y => fmt(y.price) + ' ' + kisa(y.ch) + ' (' + esc(y.user) + ' @ ' + y.loc + ')').join(' · ') + '</div>' : '') +
        '<div style="color:#6b7280">ilk görülme ' + saat(x.ilk) + ' · son kontrol ' + saat(x.t) + '</div></div>';
    }).join('') +
    f.map(([id, ad]) => {
      const d = state[id].detay;
      const degistir = d.sch !== d.bch
        ? '<div style="color:#fbbf24;margin-top:3px">Kanal değiştir: ' + uzun(d.sch) + ' → ' + uzun(d.bch) + '</div>' : '';
      const sessiz = bildirimsiz(d);
      return '<div style="margin:6px 0;padding:8px;border-radius:8px;background:#052e16;border:1px solid #16a34a' + (sessiz ? ';opacity:.6' : '') + '">' +
        '<b style="color:#4ade80">FIRSAT: ' + esc(ad) + '</b> — net kâr <b>' + fmt(net(d.buy) - d.sell) + ' (' + fmtY(yuzde(d.sell, d.buy)) + ')</b>' +
        (sessiz ? ' <span style="color:#9ca3af" title="Kâr oranı bildirim sınırının altında: ses, Chrome bildirimi ve Telegram mesajı gönderilmedi">🔕 %' + minKarYuzde().toLocaleString('tr-TR') + ' altı, bildirim yok</span>' : '') + '<br>' +
        'AL (' + uzun(d.sch) + ', Sell pazarı): <b>' + esc(d.seller) + '</b> @ ' + d.sloc + ' — ' + fmt(d.sell) + '<br>' +
        'SAT (' + uzun(d.bch) + ', Buy pazarı): <b>' + esc(d.buyer) + '</b> @ ' + d.bloc + ' — ' + fmt(d.buy) + ' → vergi sonrası ' + fmt(net(d.buy)) +
        degistir + ysatHtml(d) + '<span style="color:#6b7280">' + saat(state[id].t) + '</span></div>';
    }).join('') +
    sv.map(([id, ad]) => {
      const d = state[id].detay;
      return '<div style="margin:6px 0;padding:8px;border-radius:8px;background:#0c1e3e;border:1px solid #3b82f6">' +
        '<b style="color:#60a5fa">' + SERVER_BASLIK + ': ' + esc(ad) + '</b> — ' + uzun(d.sch) + ' diğer serverlerden ucuz: fark <b>' +
        fmt(d.ref.price - d.sell) + ' (' + fmtY(serverFarkY(d)) + ')</b><br>' +
        'AL (' + uzun(d.sch) + ', Sell pazarı): <b>' + esc(d.seller) + '</b> @ ' + d.sloc + ' — ' + fmt(d.sell) + '<br>' +
        '<span style="color:#93c5fd">Diğer serverlerde en ucuz sell: ' + serverDiger(d, ' · ', true) + '</span>' +
        '<div style="margin-top:3px;color:#c4b5fd">💼 Yeniden satış: ' + serverYsMetin(d, true) + '</div>' +
        (d.buy != null ? '<div style="margin-top:2px;color:#9ca3af">ℹ️ En yüksek buy pazar: ' + fmt(d.buy) + ' ' + kisa(d.bch) + ' (vergi sonrası ' + fmt(net(d.buy)) + ')</div>' : '') +
        '<span style="color:#6b7280">' + saat(state[id].t) + '</span></div>';
    }).join('') +
    (dl.length ? '<div style="margin:6px 0;padding:6px 8px;border-radius:8px;background:#2a1f05;border:1px solid #a16207">' +
      '<b style="color:#fbbf24">Düşük fırsatlar</b> <span style="color:#a8a29e">(Sell, Buy\'ın en fazla %' + dusukYuzde() + ' üstünde)</span>' +
      dl.map(([id, ad]) => { const d = state[id].detay;
        return '<div style="margin-top:5px">🟡 <b>' + esc(ad) + '</b> — AL: ' + fmt(d.sell) + ' ' + kisa(d.sch) + ' (' + esc(d.seller) + ' @ ' + d.sloc + ')' +
          ' — ' + ustAlt(d.sell, d.buy) + ysatHtml(d) +
          '<div style="color:#9ca3af">ℹ️ En yüksek buy pazar: ' + fmt(d.buy) + ' ' + kisa(d.bch) + ' (' + esc(d.buyer) + ' @ ' + d.bloc + ', vergi sonrası ' + fmt(net(d.buy)) + ')</div></div>'; }).join('') +
      '</div>' : '');
  }

  function uyar(ad, d, tur) {
    if (tur === 'firsat' && bildirimsiz(d)) return true;   // 4.16: kâr oranı min sınırın altında: ses, bildirim, Telegram yok
    const dusuk = tur === 'dusuk', server = tur === 'server';
    const sesBildirim = dusuk ? AYAR.dusukUyari : server ? AYAR.serverUyari !== false : true;   // sarı/mavide ses-bildirim kutuya bağlı
    if (sesBildirim && AYAR.ses !== false) try {
      if (audioCtx && audioCtx.state === 'running') {
        (dusuk ? [0] : server ? [0, 0.3] : [0, 0.25, 0.5]).forEach(t => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.frequency.value = dusuk ? 520 : server ? 660 : 880; g.gain.value = 0.15; o.connect(g); g.connect(audioCtx.destination);
          o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.15);
        });
      }
    } catch (e) {}
    if (sesBildirim) try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted')
        new Notification((dusuk ? 'Düşük fırsat: ' : server ? 'Server fiyat farkı: ' : 'FIRSAT: ') + ad, {
          body: server
            ? 'Al: ' + fmt(d.sell) + ' (' + d.seller + ', ' + uzun(d.sch) + ') — ' + uzun(d.ref.ch) + ' en ucuz ' + fmt(d.ref.price) + ', fark ' + fmtY(serverFarkY(d))
            : dusuk
            ? 'Al: ' + fmt(d.sell) + ' (' + d.seller + ', ' + uzun(d.sch) + ')' + (ysat(d) ? ' — en düşük sell pazar ' + fmt(ysat(d).fiyat) + ', yeniden satış ' + (ysat(d).kar > 0 ? 'kârı ' : 'zararı ') + fmt(Math.abs(ysat(d).kar)) : '')
            : 'Net kâr ' + fmt(net(d.buy) - d.sell) + ' (' + fmtY(yuzde(d.sell, d.buy)) + ') — al: ' + d.seller + ' (' + uzun(d.sch) + '), sat: ' + d.buyer + ' (' + uzun(d.bch) + ')'
        });
    } catch (e) {}
    if (!dusuk) document.title = '🟢 FIRSAT — ' + document.title.replace(/^🟢 FIRSAT — /, '');
    return tgFirsat(ad, d, tur, false);
  }
  // Fırsatı Telegram'a gönder. Dayandığı kanalın site verisi eskiyse (≥30 dk) gönderilmez, false döner (bekletilir);
  // veri güncellenince fırsat hâlâ açıksa kontrol() tekrar çağırır (sonra=true).
  function tgFirsat(ad, d, tur, sonra) {
    const dusuk = tur === 'dusuk', server = tur === 'server';
    if (!(TG.acik && TG.token && TG.chat && (dusuk ? TG.dusuk !== false : server ? TG.server !== false : true))) return true;
    if (tur === 'firsat' && bildirimsiz(d)) return true;
    if (svDetayEski(d, tur).length) return false;
    tgGonder((sonra ? '🕒 (Site verisi gecikmeliydi, şimdi güncel — fırsat hâlâ açık)\n' : '') + tgMesaj(ad, d, tur))
      .catch(e => { $('uskUyari').textContent = 'Telegram hatası: ' + e.message; });
    return true;
  }

  // ---------------- Buy / Sell alarmı (4.18, 4.20) ----------------
  // Buy alarmı (elindeki itemi satmak için): Buy pazarında hedef ve ÜSTÜ fiyattan alıcı çıkarsa. %5 → hedefin %5 altına kadar (dahil).
  // Sell alarmı (aradığın itemi almak için): Sell pazarında hedef ve ALTI fiyattan satıcı çıkarsa. %5 → hedefin %5 üstüne kadar (dahil).
  const YON_AD = { buy: 'BUY', sell: 'SELL' };
  const YON_IKON = { buy: '🔔', sell: '🛒' };
  const hedefFark = (fiyat, a) => (fiyat === a.fiyat ? 'tam hedef' : 'hedefin ' + fmtY(Math.abs(fiyat - a.fiyat) / a.fiyat * 100) + (fiyat > a.fiyat ? ' üstü' : ' altı'));
  const alarmAralik = a => fmt(alarmSinir(a)) + (a.yon === 'sell' ? ' ve altı sell' : ' ve üstü buy') +
    (+a.oran ? ' (hedef ' + fmt(a.fiyat) + (a.yon === 'sell' ? ', +%' : ', −%') + (+a.oran).toLocaleString('tr-TR') + ')' : '');
  // Bir itemin alarmlarını son okunan ilanlara göre değerlendir (sorgu atmaz). Yeni bir eşleşme çıkarsa uyarır.
  function alarmDegerlendir(id, sessiz) {
    const s = state[id]; if (!s) return;
    s.alarmlar = s.alarmlar || {};
    delete s.alarm;                                            // 4.18 alanı
    for (const yon of ['buy', 'sell']) {
      const a = alarmBul(id, yon);
      if (!a) { delete s.alarmlar[yon]; continue; }
      const kaynak = yon === 'buy' ? s.bIlan : s.sIlan;
      if (!kaynak) continue;
      const bl = kaynak.filter(x => AYAR.kanallar.includes(x.ch)).sort((p, q) => (yon === 'buy' ? q.price - p.price : p.price - q.price));
      const es = bl.filter(x => alarmUyar_(a, x.price));
      const o = s.alarmlar[yon];
      const b = es[0];
      const anahtar = b ? a.fiyat + '|' + a.oran + '|' + b.user + '|' + b.price + '|' + b.ch : null;
      const al = s.alarmlar[yon] = { es: es.slice(0, 6), n: es.length, en: bl[0] || null, anahtar, t: Date.now(),
        ilk: anahtar && o && o.anahtar === anahtar ? o.ilk : anahtar ? Date.now() : null };
      if (anahtar && (!o || o.anahtar !== anahtar) && !sessiz) alarmUyar(a, al);
      else if (!anahtar && a.ilkBilgi && !sessiz) {
        // Telegram'dan yeni kurulan alarm: ilk kontrolde eşleşme yoksa şu anki durumu bildir
        if (TG.token && TG.chat && TG.alarm !== false) tgGonder('ℹ️ ' + YON_AD[yon] + ' alarmı — ' + a.ad + ': ilk kontrol yapıldı, şu an eşleşen yok.\n' +
          'Hedef: ' + alarmAralik(a) + '\n' + alarmDurumMetin(a, al) + '\nÇıkınca haber vereceğim.').catch(() => {});
      }
      if (a.ilkBilgi && !sessiz) { delete a.ilkBilgi; kaydetAlarm(); }
    }
  }
  const alarmUyar_ = (a, p) => (a.yon === 'sell' ? p <= alarmSinir(a) : p >= alarmSinir(a));   // fiyat alarm aralığında mı
  const alarmDurumMetin = (a, al) => !al ? 'Henüz kontrol edilmedi.'
    : al.en ? (a.yon === 'sell' ? 'En ucuz sell' : 'En yüksek buy') + ' (seçili kanallar): ' + fmt(al.en.price) + ' ' + kisa(al.en.ch) + ' (' + al.en.user + '), ' + hedefFark(al.en.price, a)
    : 'Seçili kanallarda ' + (a.yon === 'sell' ? 'Sell' : 'Buy') + ' ilanı yok.';
  function alarmUyar(a, al) {
    const b = al.es[0], sell = a.yon === 'sell';
    if (AYAR.ses !== false) try {
      if (audioCtx && audioCtx.state === 'running') {
        const ton = sell ? [1300, 1000, 700] : [700, 1000, 1300];          // buy: yükselen, sell: inen
        [0, 0.2, 0.4, 0.8, 1.0, 1.2].forEach((t, i) => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain();
          o.frequency.value = ton[i % 3]; g.gain.value = 0.15; o.connect(g); g.connect(audioCtx.destination);
          o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.15);
        });
      }
    } catch (e) {}
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted')
        new Notification(YON_IKON[a.yon] + ' ' + YON_AD[a.yon] + ' ALARM: ' + a.ad, { body: (sell ? 'AL: ' : 'SAT: ') + fmt(b.price) + ' (' + hedefFark(b.price, a) + ') — ' + b.user + ' @ ' + b.loc + ', ' + uzun(b.ch) + (sell ? ' Sell' : ' Buy') + ' pazarı', requireInteraction: true });
    } catch (e) {}
    document.title = YON_IKON[a.yon] + ' ALARM — ' + document.title.replace(/^(🔔|🛒) ALARM — /, '');
    if (TG.token && TG.chat && TG.alarm !== false)
      tgGonder(alarmTgMesaj(a, al)).catch(e => { $('uskUyari').textContent = 'Telegram hatası: ' + e.message; });
  }
  function alarmTgMesaj(a, al) {
    const b = al.es[0], sell = a.yon === 'sell';
    const eski = [...new Set(al.es.map(x => x.ch))].filter(svEski);
    return YON_IKON[a.yon] + ' ' + YON_AD[a.yon] + ' ALARM: ' + a.ad + '\n' +
      'Hedef: ' + alarmAralik(a) + '\n\n' +
      (sell ? 'AL — ' + uzun(b.ch) + ' Sell pazarı\n' : 'SAT — ' + uzun(b.ch) + ' Buy pazarı\n') + b.user + ' @ ' + b.loc + '\n' +
      fmt(b.price) + ' (' + hedefFark(b.price, a) + ')' + (sell ? '' : '\nVergi sonrası: ' + fmt(net(b.price))) +
      (al.n > 1 ? '\n\nDiğer eşleşen (' + (al.n - 1) + '):\n' + al.es.slice(1).map(x => '• ' + fmt(x.price) + ' ' + kisa(x.ch) + ' — ' + x.user + ' @ ' + x.loc).join('\n') : '') +
      (eski.length ? '\n\n⚠️ ' + eski.map(svUyariMetin).join('\n') : '') +
      '\n\n' + new Date().toLocaleTimeString('tr-TR');
  }
  // Alarm eklendi/değişti: takip bu sekmede çalışıyorsa taze ilan varsa hemen değerlendir, yoksa sıradaki kontrol o item olsun
  function alarmEklendi(id, yon) {
    const s = state[id];
    if (s && s.alarmlar) delete s.alarmlar[yon];
    if (!running) return;
    const t = s && (yon === 'sell' ? (s.sIlan && s.sIlanT) : (s.bIlan && s.bIlanT));
    if (t && Date.now() - t < ALARM_TAZELE_MS) { alarmDegerlendir(id, false); kaydetFiyat(); }
    else if (!oncelik.includes(id)) oncelik.push(id);
  }
  // Alarm kur / güncelle (aynı item + tür için tek alarm). tg: Telegram'dan kuruldu → ilk kontrolde eşleşme yoksa durum mesajı (ilkBilgi)
  function alarmKur(id, ad, yon, fiyat, oran, tg) {
    const o = alarmBul(id, yon);
    if (o) Object.assign(o, { ad, fiyat, oran, t: Date.now() });
    else ALARM.push({ id, ad, yon, fiyat, oran, t: Date.now() });
    const a = alarmBul(id, yon);
    if (tg && !running) a.ilkBilgi = true;            // takibi başka sekme çalıştırıyor: o sekme ilk kontrolden sonra yazar
    kaydetAlarm(); alarmEklendi(id, yon);
    if (tg && running && !alSt(a)) { a.ilkBilgi = true; kaydetAlarm(); }
    renderAlarm(); render();
    return a;
  }
  function alarmSil(id, yon) {
    ALARM = ALARM.filter(a => !(a.id === id && a.yon === yon));
    if (state[id] && state[id].alarmlar) delete state[id].alarmlar[yon];
    kaydetAlarm(); kaydetFiyat(); renderAlarm(); render();
  }
  // Turda kontrol edilecekler: takip listesi + listede olmayan alarm itemleri
  const turListe = () => {
    const ek = new Map();
    ALARM.forEach(a => { if (!WATCH.some(([w]) => w === a.id) && !ek.has(a.id)) ek.set(a.id, [a.id, a.ad, true]); });
    return WATCH.concat([...ek.values()]);
  };
  const alarmAcik = () => ALARM.filter(a => alSt(a) && alSt(a).anahtar);

  function renderAlarm() {
    $('uskAlarmBtn').textContent = '🔔' + (ALARM.length ? ' ' + ALARM.length : '');
    if ($('uskAlarm').style.display === 'none') return;
    if ($('uskAlTablo').contains(document.activeElement)) return;      // kullanıcı tabloda bir değeri düzenlerken yeniden çizme
    const inp = 'background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:4px;padding:1px 4px;text-align:right';
    let h = '<tr style="color:#9ca3af;text-align:left"><th style="padding:3px 0">Tür</th><th>Item</th><th>Hedef</th><th title="Buy: hedefin bu kadar altına kadar da. Sell: hedefin bu kadar üstüne kadar da. Boş/0 = sadece hedef ve ötesi">%</th><th>Durum</th><th></th></tr>';
    if (!ALARM.length) h += '<tr><td colspan="6" style="color:#6b7280;padding:6px 0">Henüz alarm yok.</td></tr>';
    ALARM.forEach(a => {
      const al = alSt(a), k = a.id + '|' + a.yon, sell = a.yon === 'sell';
      const b = al && al.anahtar ? al.es[0] : null;
      const listede = WATCH.some(([w]) => w === a.id);
      const durum = b
        ? '<b style="color:' + (sell ? '#fda4af' : '#5eead4') + '">' + YON_IKON[a.yon] + ' ' + fmt(b.price) + ' ' + kisa(b.ch) + '</b> ' + esc(b.user) + (al.n > 1 ? ' <span style="color:#9ca3af">+' + (al.n - 1) + ' ilan</span>' : '')
        : !al ? '<span style="color:#6b7280">' + (running ? 'sırada' : 'takip durdu') + '</span>'
        : '<span style="color:#9ca3af">' + (al.en ? (sell ? 'en ucuz ' : 'en yüksek ') + fmt(al.en.price) + ' ' + kisa(al.en.ch) : 'ilan yok') + '</span>';
      h += '<tr style="border-top:1px solid #134e4a">' +
        '<td style="padding:3px 8px 3px 0"><b style="color:' + (sell ? '#fb7185' : '#2dd4bf') + '" title="' + (sell ? 'Sell alarmı: bu fiyattan ucuza satan çıkınca (almak için)' : 'Buy alarmı: bu fiyattan pahalıya alan çıkınca (satmak için)') + '">' + YON_AD[a.yon] + '</b></td>' +
        '<td title="' + a.id + (listede ? '' : ' — takip listesinde değil, sadece alarm için kontrol ediliyor') + '">' + esc(a.ad) + (listede ? '' : ' <span style="color:#6b7280">(sadece alarm)</span>') + '</td>' +
        '<td><input data-al-fiyat="' + k + '" value="' + fmt(a.fiyat) + '" style="width:92px;' + inp + '"></td>' +
        '<td><input data-al-oran="' + k + '" type="number" min="0" max="100" step="0.5" value="' + (+a.oran || '') + '" placeholder="0" style="width:44px;' + inp + '"></td>' +
        '<td style="white-space:nowrap" title="' + esc(alarmAralik(a)) + '">' + durum + '</td>' +
        '<td style="text-align:right"><span data-al-sil="' + k + '" title="Alarmı sil" style="cursor:pointer;color:#f87171">×</span></td></tr>';
    });
    $('uskAlTablo').innerHTML = h;
  }
  const alarmAnahtardan = k => { const [id, yon] = String(k || '').split('|'); return alarmBul(id, yon); };
  $('uskAlarmBtn').onclick = () => { const g = $('uskAlarm'); g.style.display = g.style.display === 'none' ? '' : 'none'; renderAlarm(); };
  $('uskAlTablo').addEventListener('click', e => { const a = alarmAnahtardan(e.target && e.target.getAttribute('data-al-sil')); if (a) alarmSil(a.id, a.yon); });
  $('uskAlTablo').addEventListener('change', e => {
    const t = e.target, fk = t.getAttribute('data-al-fiyat'), ok = t.getAttribute('data-al-oran');
    const a = alarmAnahtardan(fk || ok); if (!a) return;
    if (fk) { const f = fiyatOku(t.value); if (!f) { t.value = fmt(a.fiyat); return; } a.fiyat = f; }
    else a.oran = Math.min(100, Math.max(0, +String(t.value).replace(',', '.') || 0));
    kaydetAlarm(); alarmEklendi(a.id, a.yon); t.blur(); renderAlarm(); render();
  });
  const alarmIpucu = () => {
    const f = fiyatOku($('uskAlFiyat').value), o = Math.min(100, Math.max(0, +String($('uskAlOran').value).replace(',', '.') || 0));
    if (!$('uskAlFiyat').value.trim()) return '';
    if (!f) return 'Fiyat anlaşılamadı (ör. 5000000, 5.000.000, 5m, 5,5m, 500k)';
    return 'Alarm: ' + alarmAralik({ yon: $('uskAlYon').value, fiyat: f, oran: o });
  };
  ['uskAlFiyat', 'uskAlOran', 'uskAlYon'].forEach(i => $(i).addEventListener('input', () => { $('uskAlSonuc').textContent = alarmIpucu(); }));
  $('uskAlYon').addEventListener('change', () => { $('uskAlYon').style.borderColor = $('uskAlYon').value === 'sell' ? '#f43f5e' : '#14b8a6'; $('uskAlSonuc').textContent = alarmIpucu(); });
  async function alarmEklePanel() {
    const yon = $('uskAlYon').value === 'sell' ? 'sell' : 'buy';
    const ad = $('uskAlAd').value.trim(), arti = $('uskAlArti').value.trim(), f = fiyatOku($('uskAlFiyat').value);
    const oran = Math.min(100, Math.max(0, +String($('uskAlOran').value).replace(',', '.') || 0));
    const sonuc = $('uskAlSonuc');
    if (!ad) { sonuc.textContent = 'Item adını ya da kodunu yaz.'; return; }
    if (!f) { sonuc.textContent = 'Fiyatı yaz (ör. 5000000 ya da 5m).'; return; }
    sonuc.textContent = 'Aranıyor...';
    try {
      const r = await alarmItemBul(ad, arti);
      if (!r.length) { sonuc.textContent = 'Bulunamadı. Adı sitedeki gibi yaz (ör. "Iron Bow") ve + seviyesini ayrı kutuya gir ya da item kodunu yaz. Item şu an pazarda hiç yoksa adla bulunamaz, kodla kurabilirsin.'; return; }
      if (r.length > 1 && !yakinTek(r)) {
        sonuc.innerHTML = (r.yakin ? '"' + esc(ad) + '" bulunamadı. Bunlardan biri mi? ' : 'Birden fazla item var, hangisi? ') + r.map(([iid, nm]) => '<a href="#" data-al-sec="' + iid + '" data-al-ad="' + esc(nm) + '" style="color:#5eead4">' + esc(nm) + ' (' + iid + ')</a>').join(' · ');
        sonuc.onclick = e => {
          const iid = e.target && e.target.getAttribute('data-al-sec'); if (!iid) return; e.preventDefault();
          const a = alarmKur(iid, e.target.getAttribute('data-al-ad'), yon, f, oran);
          sonuc.onclick = null; sonuc.textContent = YON_AD[yon] + ' alarmı kuruldu: ' + a.ad + ' — ' + alarmAralik(a);
        };
        return;
      }
      const a = alarmKur(r[0][0], r[0][1], yon, f, oran);
      sonuc.textContent = (r.yakin ? '"' + ad + '" bulunamadı, en yakın item seçildi. ' : '') + YON_AD[yon] + ' alarmı kuruldu: ' + a.ad + ' — ' + alarmAralik(a) + (running ? '' : ' (Takip durmuş: çalışması için Başlat\'a bas.)');
      $('uskAlAd').value = ''; $('uskAlArti').value = ''; $('uskAlFiyat').value = '';
    } catch (e) { sonuc.textContent = 'Hata: ' + e.message; }
  }
  $('uskAlEkle').onclick = alarmEklePanel;
  ['uskAlAd', 'uskAlFiyat', 'uskAlArti', 'uskAlOran'].forEach(i => $(i).addEventListener('keydown', e => { if (e.key === 'Enter') alarmEklePanel(); }));

  // ---------------- Veri ----------------
  // Marj: tek sorguda tüm Atlas kanallarının en düşük Sell / en yüksek Buy değeri
  async function marj(id) {
    const r = await fetch(BASE + '/arsiv/itemMargin?item_id=' + encodeURIComponent(id) + '&family=atlas');
    if (!r.ok) throw new Error('marj ' + r.status);
    const d = await r.json();
    const rows = {};
    (d.rows || []).forEach(x => {
      const k = (x.server || '').toUpperCase().replace(/\s+/g, '');
      if (KANALLAR[k]) rows[k] = { sell: x.sell_min, buy: x.buy_max };
    });
    return { rows, name: (d.name || '').trim() };
  }

  async function liste(params, retried) {
    const fd = new URLSearchParams(Object.assign({
      fingerprint: window.browserFingerprint || '', req_token: window.REQ_TOKEN || '', pageCount: 1, searchValue: '',
      chooseKind98: 1, exactItemID: '', exactUser: '', merchantType: 0, orderType: 0, limitType: 48,
      serverType: FAMILY_TYPE, searchType: 0, itemType: 0, minVal: 0, maxVal: 0,
      weaponChecked: false, shieldChecked: false, armorChecked: false, pauldronChecked: false, padsChecked: false,
      helmetChecked: false, gauntlesChecked: false, bootsChecked: false, warriorChecked: false, rogueChecked: false,
      mageChecked: false, priestChecked: false, Item_Arti: 0, tarih: ''
    }, params));
    sonSorgu = Date.now();
    const r = await fetch(BASE + '/dashboard/getItemList', { method: 'POST', body: fd, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    if (r.status === 403 && !retried && typeof window.uskRefreshToken === 'function') {
      await window.uskRefreshToken(); await sleep(3000); return liste(params, true);
    }
    if (!r.ok) throw new Error('liste ' + r.status);
    return r.text();
  }

  // Bir itemin ilanları: tüm Atlas kanallarından tek sorguda (0,0 lokasyon hariç). mt: 0=Sell, 1=Buy
  // sifirDahil=true: 0,0 ilanlar da döner ama sifir:true ile işaretlenir (sadece fiyat ipucunda göstermek için)
  async function ilanlar(id, mt, sifirDahil) {
    const html = await liste({ exactItemID: id, merchantType: mt, orderType: mt, serverType: FAMILY_TYPE, limitType: mt ? 48 : 96 });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [];
    doc.querySelectorAll('tr').forEach(tr => {
      const ib = tr.querySelector('[data-usk-filter-kind="item"]'); if (!ib || ib.getAttribute('data-filter-id') !== id) return;
      const ub = tr.querySelector('[data-usk-filter-kind="user"]');
      const loc = tr.querySelector('.item-properties');
      const tds = tr.querySelectorAll('td'); const sp = tds[3] && tds[3].querySelector('span');
      const x = loc ? +loc.dataset.x : null, z = loc ? +loc.dataset.z : null;
      const sifir = x === 0 && z === 0;
      if (sifir && !sifirDahil) return;                     // KURAL: 0,0 lokasyon sayılmaz
      const price = sp ? +sp.textContent.replace(/\D/g, '') : 0; if (!price) return;
      const ch = ((tds[4] && tds[4].textContent) || '').toUpperCase().replace(/\s+/g, '');
      if (!KANALLAR[ch]) return;
      const ilan = { user: ub ? ub.textContent.trim() : '?', loc: loc ? x + ',' + z : '-', price, ch };
      if (sifir) ilan.sifir = true;
      out.push(ilan);
    });
    return out;
  }
  // Her Atlas kanalında, farklı satıcılara ait en düşük 2 Sell fiyatının ortalaması
  function kanalOrtalama(sl) {
    const o = {};
    for (const k of Object.keys(KANALLAR)) {
      const fiyatlar = [], gorulen = new Set();
      sl.filter(x => x.ch === k).sort((p, q) => p.price - q.price).forEach(x => {
        if (fiyatlar.length < 2 && !gorulen.has(x.user)) { gorulen.add(x.user); fiyatlar.push(x.price); }
      });
      o[k] = fiyatlar.length ? { ort: Math.round(fiyatlar.reduce((p, q) => p + q, 0) / fiyatlar.length), n: fiyatlar.length } : null;
    }
    return o;
  }

  // 4.17: ucuz serverin dışında en az 2 serverde daha Sell ilanı olmalı (tek serverdeki yüksek ilan yemleme olabilir)
  const SERVER_MIN_DIGER = 2;
  // Marj özetine göre server fiyat farkı adayı mı? (en ucuz server, diğerlerinin en ucuzundan en az %X ucuz)
  function serverAdayi(rows, x) {
    const v = Object.keys(KANALLAR).map(k => rows[k] && rows[k].sell).filter(p => p != null && p > 0).sort((a, b) => a - b);
    return v.length >= 1 + SERVER_MIN_DIGER && v[1] >= v[0] * (1 + x / 100);
  }
  // İlanlardan (0,0 hariç, 4 server) doğrulama: her serverin en ucuz ilanı; en ucuz server diğerlerinin en ucuzuyla kıyaslanır
  function serverHesapla(sl, x) {
    const enUcuz = {};
    sl.forEach(i => { if (!enUcuz[i.ch] || i.price < enUcuz[i.ch].price) enUcuz[i.ch] = i; });
    const kanallar = Object.keys(enUcuz).sort((a, b) => enUcuz[a].price - enUcuz[b].price);
    if (kanallar.length < 1 + SERVER_MIN_DIGER) return null;   // 4.17: ucuz server + en az 2 başka serverde ilan yoksa kıyas yok (yemleme koruması)
    const c = enUcuz[kanallar[0]], ref = enUcuz[kanallar[1]];
    if (ref.price < c.price * (1 + x / 100)) return null;
    const diger = {};
    kanallar.slice(1).forEach(k => { diger[k] = { price: enUcuz[k].price, user: enUcuz[k].user }; });
    return { sell: c.price, seller: c.user, sloc: c.loc, sch: c.ch,
      ref: { price: ref.price, user: ref.user, ch: ref.ch }, diger };
  }

  // İlanlardan (0,0 hariç) her kanalın en düşük Sell / en yüksek Buy fiyatı (Marj özeti 0,0 ilanları da sayıyor)
  function temizSatir(sl, bl) {
    const o = {};
    for (const k of Object.keys(KANALLAR)) {
      let sell = null, buy = null;
      (sl || []).forEach(x => { if (x.ch === k && !x.sifir && (sell == null || x.price < sell)) sell = x.price; });
      (bl || []).forEach(x => { if (x.ch === k && !x.sifir && (buy == null || x.price > buy)) buy = x.price; });
      if (sell != null || buy != null) o[k] = { sell, buy };
    }
    return o;
  }

  // sadeceAlarm (4.18): takip listesinde olmayan alarm itemi; sadece alarmın gerektirdiği taraf (Buy/Sell) okunur, fırsat hesabı yapılmaz
  async function kontrol(id, ad, sadeceAlarm) {
    const s = state[id] = state[id] || {};
    const m = await marj(id);
    s.t = new Date(); s.ver = null;
    delete s.sell; delete s.buy;                            // eski sürüm alanları
    // Bu kontrolde çekilen ilanlar (aynı sorgu bir kontrolde iki kez atılmaz; sorgular arası en az 2,5 sn)
    const cekilen = {};
    const ilanAl = async mt => {
      if (cekilen[mt]) return cekilen[mt];
      const bekle = 2500 - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
      const list = await ilanlar(id, mt, true); ILAN[id + '|' + mt] = { t: Date.now(), list };
      return (cekilen[mt] = list);
    };
    // KURAL: 0,0 lokasyonlu ilanlar tabloya ve hesaplara girmez. Marj özeti onları da sayar, bu yüzden
    // bir kanalın Marj fiyatı son ilan kontrolünden beri değiştiyse o tarafın (Sell/Buy) ilanları açılıp 0,0'lar ayıklanır.
    // Marj değişmediyse önceki temiz sonuç kullanılır (sorgu atılmaz).
    const sk = JSON.stringify(Object.keys(KANALLAR).map(k => (m.rows[k] ? m.rows[k].sell : null)));
    const bk = JSON.stringify(Object.keys(KANALLAR).map(k => (m.rows[k] ? m.rows[k].buy : null)));
    const tm = s.temiz && s.temiz.v === 2 ? s.temiz : { v: 2 };
    // Alarm itemi: o tarafın ilanları hiç okunmadıysa ya da 10 dk'dan eskiyse Marj değişmese de yeniden oku
    // (Marj sadece en iyi fiyatı gösterir; onun gerisine kurulan yeni bir ilan ya da 0,0 ilanın gölgesinde kalan ilan böylece kaçmaz)
    const alB = !!alarmBul(id, 'buy'), alS = !!alarmBul(id, 'sell');
    if (alB && (!s.bIlan || Date.now() - (s.bIlanT || 0) > ALARM_TAZELE_MS)) tm.bk = null;
    if (alS && (!s.sIlan || Date.now() - (s.sIlanT || 0) > ALARM_TAZELE_MS)) tm.sk = null;
    if ((!sadeceAlarm || alS) && tm.sk !== sk) {
      const sl = Object.values(m.rows).some(r => r.sell != null) ? await ilanAl(0) : [];
      tm.sk = sk; tm.s = temizSatir(sl, null);
      s.sIlan = sl.filter(x => !x.sifir).map(x => ({ user: x.user, loc: x.loc, price: x.price, ch: x.ch }));   // sell alarmı için (0,0 hariç)
      s.sIlanT = Date.now();
    }
    if ((!sadeceAlarm || alB) && tm.bk !== bk) {
      const bl = Object.values(m.rows).some(r => r.buy != null) ? await ilanAl(1) : [];
      tm.bk = bk; tm.b = temizSatir(null, bl);
      s.bIlan = bl.filter(x => !x.sifir).map(x => ({ user: x.user, loc: x.loc, price: x.price, ch: x.ch }));   // buy alarmı için (0,0 hariç)
      s.bIlanT = Date.now();
    }
    s.temiz = tm;
    const rows = {};
    for (const k of Object.keys(KANALLAR)) {
      const sv = tm.s && tm.s[k] ? tm.s[k].sell : null, bv = tm.b && tm.b[k] ? tm.b[k].buy : null;
      if (sv != null || bv != null) rows[k] = { sell: sv, buy: bv };
    }
    s.rows = rows;                                          // tabloda gösterilen: 0,0 ayıklanmış fiyatlar
    alarmDegerlendir(id, false);
    if (sadeceAlarm) { kaydetFiyat(); return; }
    const e = enIyi(rows);
    const anahtar = ayarAnahtar();
    const yz = dusukYuzde();
    const gercekAday = e.sell != null && e.buy != null && net(e.buy) - e.sell >= MIN_NET_KAR;
    const dusukAday = !gercekAday && yz > 0 && e.sell != null && e.buy != null && e.sell <= e.buy * (1 + yz / 100);
    let tur = null;                                          // 'firsat' | 'dusuk' | 'server' | null
    let adayDetay = null;                                    // yeşil/sarı için bulunan detay (mavi ile karşılaştırıldıktan sonra kaydedilir)
    if (gercekAday || dusukAday) {
      // Marj aday gösteriyor: ilanları açıp 0,0 olanları ayıklayarak doğrula.
      // Fiyatlar son doğrulamadan beri değişmediyse aynı sonucu kullan (gereksiz sorgu atma).
      const kaynak = anahtar + '|' + JSON.stringify(AYAR.kanallar.map(k => rows[k] || null));
      let bs = null, bb = null, ik = null, ort = null;
      if (s.kaynak === kaynak && s.vb) { bs = s.vb.bs; bb = s.vb.bb; ik = s.vb.ik || null; ort = s.vb.ort || null; }
      else {
        const slTum = await ilanAl(0);
        const blTum = await ilanAl(1);
        const slHepsi = slTum.filter(x => !x.sifir), blHepsi = blTum.filter(x => !x.sifir);   // KURAL: 0,0 sayılmaz
        ort = kanalOrtalama(slHepsi);
        const sl = slHepsi.filter(x => AYAR.kanallar.includes(x.ch)), bl = blHepsi.filter(x => AYAR.kanallar.includes(x.ch));
        if (AYAR.capraz) {
          sl.forEach(x => { if (!bs || x.price < bs.price) bs = x; });
          bl.forEach(x => { if (!bb || x.price > bb.price) bb = x; });
        } else {
          let enIyiFark = null;
          for (const k of AYAR.kanallar) {
            let ks = null, kb = null;
            sl.forEach(x => { if (x.ch === k && (!ks || x.price < ks.price)) ks = x; });
            bl.forEach(x => { if (x.ch === k && (!kb || x.price > kb.price)) kb = x; });
            if (ks && kb && (enIyiFark == null || net(kb.price) - ks.price > enIyiFark)) { enIyiFark = net(kb.price) - ks.price; bs = ks; bb = kb; }
          }
        }
        // Yeniden satış referansı: alacağın satıcı dışındaki en ucuz satıcı (aynı kanalda ya da kanallar arası moddaysa seçili kanallarda)
        if (bs) sl.forEach(x => { if (x.user !== bs.user && (AYAR.capraz || x.ch === bs.ch) && (!ik || x.price < ik.price)) ik = x; });
        s.kaynak = kaynak; s.vb = { bs, bb, ik, ort };
      }
      s.ver = { anahtar, sell: bs ? bs.price : null, sch: bs ? bs.ch : null, buy: bb ? bb.price : null, bch: bb ? bb.ch : null };
      if (bs && bb) {
        if (net(bb.price) - bs.price >= MIN_NET_KAR) tur = 'firsat';
        else if (yz > 0 && bs.price <= bb.price * (1 + yz / 100)) tur = 'dusuk';
      }
      if (tur) adayDetay = { sell: bs.price, seller: bs.user, sloc: bs.loc, sch: bs.ch, buy: bb.price, buyer: bb.user, bloc: bb.loc, bch: bb.ch,
        ik: ik ? { price: ik.price, user: ik.user, ch: ik.ch } : null, ort };
    } else { s.kaynak = null; s.vb = null; }
    // --- Server fiyat farkı (mavi): 4 Atlas serverinin Sell pazarı karşılaştırılır (seçili kanallardan bağımsız) ---
    // Yeşil fırsat varsa o öncelikli; yoksa mavi, yoksa sarı gösterilir.
    const sx = serverYuzde();
    let sd = null;
    if (tur !== 'firsat' && sx > 0 && serverAdayi(rows, sx)) {
      // Marj aday gösteriyor: Sell ilanlarını açıp 0,0'ları ayıklayarak doğrula (fiyatlar değişmediyse sorgu atma)
      const skaynak = 'm' + SERVER_MIN_DIGER + '|' + sx + '|' + JSON.stringify(Object.keys(KANALLAR).map(k => (rows[k] ? rows[k].sell : null)));
      if (s.skaynak === skaynak && s.sv !== undefined) sd = s.sv;
      else {
        const slTum = await ilanAl(0);
        sd = serverHesapla(slTum.filter(x => !x.sifir), sx);
        s.skaynak = skaynak; s.sv = sd;
      }
    } else { s.skaynak = null; s.sv = undefined; }
    let d = adayDetay;
    if (sd && tur !== 'firsat') {
      // Bilgi: en yüksek buy pazar (0,0 hariç, 4 server)
      let bb = null;
      Object.keys(KANALLAR).forEach(k => { const r = rows[k]; if (r && r.buy != null && (!bb || r.buy > bb.buy)) bb = { buy: r.buy, bch: k }; });
      d = Object.assign({}, sd, { buy: bb ? bb.buy : null, bch: bb ? bb.bch : null });
      tur = 'server';
    }
    if (tur) {
      const o = s.detay;
      const yeni = !o || s.detayTur !== tur || o.sell !== d.sell || o.sch !== d.sch || o.seller !== d.seller ||
        (tur !== 'server' && (o.buy !== d.buy || o.bch !== d.bch || o.buyer !== d.buyer));
      s.detay = d; s.detayTur = tur;
      if (yeni) s.tgBekle = !uyar(ad, d, tur);
      else if (s.tgBekle && !svDetayEski(d, tur).length) s.tgBekle = !tgFirsat(ad, d, tur, true);
    }
    s.tur = tur; s.firsat = tur === 'firsat';
    if (!tur) { s.detay = null; s.detayTur = null; s.tgBekle = false; }
    kaydetFiyat();
    gecmisGuncelle(id, ad, tur ? s.detay : null, tur);
  }

  // ---------------- Telegram ----------------
  function tgGoster() {
    $('uskTgToken').value = TG.token || ''; $('uskTgChat').value = TG.chat || '';
    $('uskTgAcik').checked = !!TG.acik;
    $('uskTgDusuk').checked = TG.dusuk !== false;
    $('uskTgServer').checked = TG.server !== false;
    $('uskTgKomut').checked = TG.komut !== false;
    $('uskTgAlarm').checked = TG.alarm !== false;
    $('uskTgBtn').textContent = 'Telegram' + (TG.acik && TG.token && TG.chat ? ' ✓' : '');
  }
  function tgKaydet() {
    TG.token = $('uskTgToken').value.trim(); TG.chat = $('uskTgChat').value.trim(); TG.acik = $('uskTgAcik').checked; TG.dusuk = $('uskTgDusuk').checked; TG.server = $('uskTgServer').checked; TG.komut = $('uskTgKomut').checked; TG.alarm = $('uskTgAlarm').checked;
    ls.set(K_TG, TG); tgGoster();
  }
  async function tgApi(metot, params, signal) {
    if (!TG.token) throw new Error('Bot token girilmedi');
    const r = await fetch('https://api.telegram.org/bot' + TG.token + '/' + metot, { method: 'POST', body: new URLSearchParams(params || {}), signal });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || ('HTTP ' + r.status));
    return j.result;
  }
  const tgGonder = text => tgApi('sendMessage', { chat_id: TG.chat, text, disable_web_page_preview: 'true' });
  function tgMesaj(ad, d, tur) {
    const saatStr = '\n\n' + new Date().toLocaleTimeString('tr-TR');
    const y = ysat(d);
    const ysBlok = y ? 'En düşük sell pazar: ' + fmt(y.fiyat) + ' (' + uzun(y.ch) + ', ' + y.user + ')\n' +
      'Alıp bu fiyata pazara koyarsan vergi sonrası ' + fmt(y.net) + '\n' +
      (y.kar > 0 ? 'Kâr: ' : 'Zarar: ') + fmt(Math.abs(y.kar)) + ' (' + fmtY(y.yz) + ')' : '';
    if (tur === 'server') {
      return '🔵 ' + SERVER_BASLIK + ': ' + ad + '\n' +
        uzun(d.sch) + ' diğer serverlerden ucuz: fark ' + fmt(d.ref.price - d.sell) + ' (' + fmtY(serverFarkY(d)) + ')\n\n' +
        'AL — ' + uzun(d.sch) + ' Sell pazarı\n' + d.seller + ' @ ' + d.sloc + '\n' + fmt(d.sell) + '\n\n' +
        '📊 Diğer serverlerde en ucuz sell\n' + serverDiger(d, '\n', false) + '\n\n' +
        '💼 YENİDEN SATIŞ\n' + serverYsMetin(d, false) +
        (d.buy != null ? '\n\nℹ️ BİLGİ — en yüksek buy pazar: ' + fmt(d.buy) + ' (' + uzun(d.bch) + ', vergi sonrası ' + fmt(net(d.buy)) + ')' : '') +
        saatStr;
    }
    if (tur === 'dusuk') {
      // Düşük fırsat: kâr beklemeli (yeniden satış). Buy pazarı sadece bilgi olarak, en sonda.
      return '🟡 DÜŞÜK FIRSAT: ' + ad + '\n' +
        'Sell, ' + ustAlt(d.sell, d.buy) + '\n' +
        'Vergi sonrası: ' + fmt(net(d.buy) - d.sell) + ' (' + fmtY(yuzde(d.sell, d.buy)) + ')\n\n' +
        'AL — ' + uzun(d.sch) + ' Sell pazarı\n' + d.seller + ' @ ' + d.sloc + '\n' + fmt(d.sell) + '\n\n' +
        '💼 YENİDEN SATIŞ\n' + ysMetin(d, false).m + '\n\n' +
        (ysMetin(d, false).o ? ysMetin(d, false).o + '\n\n' : '') +
        'ℹ️ BİLGİ — ' + uzun(d.bch) + ' Buy pazarı\n' + d.buyer + ' @ ' + d.bloc + '\n' +
        'En yüksek buy pazar: ' + fmt(d.buy) + ' (vergi sonrası ' + fmt(net(d.buy)) + ')' +
        saatStr;
    }
    return '🟢 FIRSAT: ' + ad + '\n' +
      'Net kâr: ' + fmt(net(d.buy) - d.sell) + ' (' + fmtY(yuzde(d.sell, d.buy)) + ')\n\n' +
      'AL — ' + uzun(d.sch) + ' Sell pazarı\n' + d.seller + ' @ ' + d.sloc + '\n' + fmt(d.sell) + '\n\n' +
      'SAT — ' + uzun(d.bch) + ' Buy pazarı\n' + d.buyer + ' @ ' + d.bloc + '\n' + fmt(d.buy) + ' (vergi sonrası ' + fmt(net(d.buy)) + ')' +
      (d.sch !== d.bch ? '\n\n⚠️ Kanal değiştir: ' + uzun(d.sch) + ' → ' + uzun(d.bch) : '') +
      (y ? '\n\n💼 YENİDEN SATIŞ\n' + ysBlok.replace('En düşük sell pazar: ', 'Sonraki en ucuz satıcı: ') : '') +
      saatStr;
  }
  ['uskTgToken', 'uskTgChat', 'uskTgDusuk', 'uskTgServer', 'uskTgKomut', 'uskTgAlarm'].forEach(i => $(i).addEventListener('change', tgKaydet));
  $('uskTgAcik').onchange = () => {
    tgKaydet();
    $('uskTgDurum').textContent = TG.acik ? (TG.token && TG.chat ? 'Açık: yeni fırsatlar Telegram\'a gönderilecek.' : 'Önce token ve Chat ID gir.') : 'Kapalı.';
  };
  $('uskTgBtn').onclick = () => { const t = $('uskTg'); t.style.display = t.style.display === 'none' ? '' : 'none'; };
  $('uskTgBul').onclick = async () => {
    tgKaydet(); $('uskTgDurum').textContent = 'Aranıyor...';
    try {
      if (tgPollAbort) { tgPollAbort.abort(); await sleep(500); }      // komut dinleyicisiyle çakışmasın
      const up = await tgApi('getUpdates', {});
      const son = up.slice().reverse().find(u => (u.message || u.edited_message || u.channel_post));
      const m = son && (son.message || son.edited_message || son.channel_post);
      const m2 = m || tgSonGelen;                                         // dinleyici mesajı zaten aldıysa
      if (!m2) { $('uskTgDurum').textContent = 'Mesaj bulunamadı. Telegram\'da botuna /start yaz, sonra tekrar bas.'; return; }
      $('uskTgChat').value = String(m2.chat.id); tgKaydet();
      $('uskTgDurum').textContent = 'Chat ID bulundu: ' + m2.chat.id + ' (' + (m2.chat.first_name || m2.chat.title || '') + ')';
    } catch (e) { $('uskTgDurum').textContent = 'Hata: ' + e.message; }
  };
  $('uskTgTest').onclick = async () => {
    tgKaydet(); $('uskTgDurum').textContent = 'Gönderiliyor...';
    try {
      await tgGonder('✅ USKO Pazar takip programı bağlandı. Fırsat bulunca buraya yazacağım.\nÖrnek:\n\n' +
        tgMesaj('Örnek Item (+7)', { sell: 1000000, seller: 'Satici', sloc: '810,550', sch: 'ATLAS3', buy: 1100000, buyer: 'Alici', bloc: '805,560', bch: 'ATLAS4' }));
      $('uskTgDurum').textContent = 'Test mesajı gönderildi, Telegram\'a bak.';
    } catch (e) { $('uskTgDurum').textContent = 'Hata: ' + e.message; }
  };

  // ---------------- Fırsat geçmişi ----------------
  const tarihSaat = t => new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const sure = ms => { const dk = Math.round(ms / 60000); return dk < 1 ? '<1 dk' : dk < 60 ? dk + ' dk' : Math.floor(dk / 60) + ' sa ' + (dk % 60) + ' dk'; };
  function gecmisKaydet() { if (GECMIS.length > GECMIS_MAX) GECMIS = GECMIS.slice(-GECMIS_MAX); ls.set(K_GECMIS, GECMIS); }
  // Her kontrolde çağrılır: yeni fırsatı kaydeder, süren fırsatın "son görülme"sini günceller, biteni kapatır
  const GECMIS_BIRLESTIR_DK = 60;   // Aynı ilan bu süre içinde tekrar en iyi olursa yeni satır açma, eskisini yeniden aç
  const ayniIlan = (g, d, tur) => (tur === 'server'
    ? g.sell === d.sell && g.seller === d.seller && g.sch === d.sch       // mavi: aynı satıcının aynı ilanı (diğer serverin fiyatı değişse de aynı fırsat)
    : g.sell === d.sell && g.buy === d.buy && g.seller === d.seller && g.buyer === d.buyer && g.sch === d.sch && g.bch === d.bch) &&
    (g.tur || 'firsat') === tur;
  function gecmisGuncelle(id, ad, d, tur) {
    tur = tur || 'firsat';
    const now = Date.now();
    let acik = null;
    for (let i = GECMIS.length - 1; i >= 0; i--) if (GECMIS[i].id === id && !GECMIS[i].bitti) { acik = GECMIS[i]; break; }
    if (d) {
      if (acik && ayniIlan(acik, d, tur)) {
        acik.son = now;
        if (tur === 'server') Object.assign(acik, { buy: d.ref.price, bch: d.ref.ch, buyer: d.ref.user, kar: Math.round(net(d.ref.price) - d.sell),
          ysFiyat: d.ref.price, ysKar: Math.round(net(d.ref.price) - d.sell) });
      }
      else {
        if (acik) acik.bitti = now;
        // Araya başka bir satıcı girip çıktıysa: aynı ilanın yakın zamanda kapanmış satırını yeniden aç
        let eskiNo = -1;
        for (let i = GECMIS.length - 1; i >= 0; i--) {
          const g = GECMIS[i];
          if (g.id === id && g.bitti && now - g.bitti <= GECMIS_BIRLESTIR_DK * 60000 && ayniIlan(g, d, tur)) { eskiNo = i; break; }
        }
        if (eskiNo >= 0) {
          const g = GECMIS.splice(eskiNo, 1)[0];
          delete g.bitti; g.son = now; g.tekrar = (g.tekrar || 0) + 1;
          GECMIS.push(g);                                    // listenin en üstüne taşı
        } else if (tur === 'server') {
          // Mavi: "Sat" sütununda diğer serverdeki en ucuz satıcı (yeniden satış referansı) tutulur
          const kar = Math.round(net(d.ref.price) - d.sell);
          GECMIS.push({ id, ad, tur, ilk: now, son: now, sell: d.sell, seller: d.seller, sloc: d.sloc, sch: d.sch,
            buy: d.ref.price, buyer: d.ref.user, bloc: '', bch: d.ref.ch, kar, ysFiyat: d.ref.price, ysKar: kar });
        } else {
          GECMIS.push({ id, ad, tur, ilk: now, son: now, sell: d.sell, seller: d.seller, sloc: d.sloc, sch: d.sch,
            buy: d.buy, buyer: d.buyer, bloc: d.bloc, bch: d.bch, kar: Math.round(net(d.buy) - d.sell),
            ysFiyat: ysat(d) ? ysat(d).fiyat : null, ysKar: ysat(d) ? Math.round(ysat(d).kar) : null });
        }
      }
    } else if (acik) acik.bitti = now;
    else return;
    gecmisKaydet(); renderGecmis();
  }
  function renderGecmis() {
    $('uskGecmisBtn').textContent = 'Geçmiş (' + GECMIS.length + ')';
    if ($('uskGecmis').style.display === 'none') return;
    const kk = k => (k ? ' <span style="color:#60a5fa">' + kisa(k) + '</span>' : '');
    let h = '<tr style="color:#9ca3af;text-align:left"><th>Görüldü</th><th>Item</th><th>Al (Sell)</th><th>Sat (Buy)</th><th style="text-align:right">Net kâr/zarar</th><th style="text-align:right">Süre</th></tr>';
    if (!GECMIS.length) h += '<tr><td colspan="6" style="color:#6b7280;padding:6px 0">Henüz yakalanan fırsat yok.</td></tr>';
    GECMIS.slice().reverse().slice(0, 300).forEach(g => {
      const durum = g.bitti ? sure(g.son - g.ilk) + '<br><span style="color:#6b7280">kapandı</span>' : '<span style="color:#4ade80">açık</span>';
      const tekrarNot = g.tekrar ? '<br><span style="color:#6b7280" title="Arada başka bir satıcı daha ucuza koyup çekildi">' + g.tekrar + ' kez araya girildi</span>' : '';
      h += '<tr style="border-top:1px solid #1f2937;vertical-align:top">' +
        '<td style="padding:3px 4px 3px 0;white-space:nowrap">' + tarihSaat(g.ilk) + '</td>' +
        '<td>' + (g.tur === 'dusuk' ? '🟡 ' : g.tur === 'server' ? '🔵 ' : '🟢 ') + esc(g.ad) + '</td>' +
        '<td>' + fmt(g.sell) + kk(g.sch) + '<br><span style="color:#9ca3af">' + esc(g.seller) + ' @ ' + g.sloc + '</span></td>' +
        (g.tur === 'server'
          ? '<td>' + fmt(g.buy) + kk(g.bch) + '<br><span style="color:#9ca3af">diğer server sell: ' + esc(g.buyer) + '</span></td>' +
            '<td style="text-align:right;color:#c4b5fd;font-weight:700" title="Diğer serverde bu fiyatla koyarsan vergi sonrası">💼 ' + (g.ysKar > 0 ? '+' : '') + fmt(g.ysKar) +
            '<br><span style="font-weight:400">' + fmtY(yuzde(g.sell, g.buy)) + '</span></td>'
          : '<td>' + fmt(g.buy) + kk(g.bch) + '<br><span style="color:#9ca3af">' + esc(g.buyer) + ' @ ' + g.bloc + '</span></td>' +
        '<td style="text-align:right;color:' + (g.kar > 0 ? '#4ade80' : '#fbbf24') + ';font-weight:700">' + fmt(g.kar) + '<br><span style="font-weight:400">' + fmtY(yuzde(g.sell, g.buy)) + '</span>' +
          (g.ysKar != null ? '<br><span style="font-weight:400;color:#c4b5fd" title="Yeniden satış: ' + fmt(g.ysFiyat) + '">💼 ' + (g.ysKar > 0 ? '+' : '') + fmt(g.ysKar) + '</span>' : '') + '</td>') +
        '<td style="text-align:right;white-space:nowrap">' + durum + tekrarNot + '</td></tr>';
    });
    $('uskGecmisTablo').innerHTML = h;
  }
  $('uskGecmisBtn').onclick = () => {
    const g = $('uskGecmis'); g.style.display = g.style.display === 'none' ? '' : 'none'; renderGecmis();
  };
  $('uskCsv').onclick = () => {
    const sat = [['Tur', 'Ilk gorulme', 'Son gorulme', 'Kapandi', 'Item', 'Kod', 'Sell', 'Sell kanal', 'Satici', 'Satici lok', 'Buy', 'Buy kanal', 'Alici', 'Alici lok', 'Net kar', 'Kar %', 'Yeniden satis fiyati', 'Yeniden satis kar']];
    const t = x => (x ? new Date(x).toLocaleString('tr-TR') : '');
    GECMIS.forEach(g => sat.push([g.tur === 'dusuk' ? 'Dusuk firsat' : g.tur === 'server' ? 'Server fiyat farki' : 'Firsat', t(g.ilk), t(g.son), t(g.bitti), g.ad, g.id, g.sell, uzun(g.sch || 'ATLAS4'), g.seller, g.sloc,
      g.buy, uzun(g.bch || 'ATLAS4'), g.buyer, g.bloc, g.kar, (yuzde(g.sell, g.buy) || 0).toFixed(1).replace('.', ','), g.ysFiyat, g.ysKar]));
    const csv = '﻿' + sat.map(r => r.map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'firsat_gecmisi_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  };
  let silOnay = false;
  $('uskGecmisSil').onclick = () => {
    if (!silOnay) { silOnay = true; $('uskGecmisSil').textContent = 'Emin misin? Tekrar bas'; setTimeout(() => { silOnay = false; $('uskGecmisSil').textContent = 'Temizle'; }, 4000); return; }
    silOnay = false; $('uskGecmisSil').textContent = 'Temizle';
    GECMIS = []; gecmisKaydet(); renderGecmis();
  };


  function svRender() {
    const el = $('uskSonVeri'); if (!el) return;
    const ks = Object.keys(KANALLAR);
    if (!ks.some(k => SONVERI[k])) { el.innerHTML = '<span title="Sitenin ana sayfasındaki sunucu düğmelerinden okunur">Site son veri: okunamadı</span>'; return; }
    const g = svGuncel();
    el.innerHTML = '<span title="Sitenin her kanal için oyundan en son veri aldığı saat (site normalde 0–4 dk\'da bir günceller). ' +
      'Kırmızı: ' + SV_KIRMIZI_DK + ' dk\'dan eski, o kanalın fiyatları güncel değil. Saatler 5 dk\'da bir siteden yeniden okunur.">Site son veri:</span> ' + ks.map(k => {
        const dk = svDk(k);
        return '<span style="margin-right:10px;color:' + svRenk(dk) + (svEski(k) ? ';font-weight:700' : '') + '" title="' + uzun(k) + ' son veri ' + svSaat(k) + '">' +
          kisa(k) + ' ' + svSaat(k) + ' <span style="opacity:.8">(' + svSure(dk) + ')</span>' + (svEski(k) ? ' ⚠' : '') + '</span>';
      }).join('') + (g ? '' : '<span style="color:#9ca3af" title="Sitenin güncel saatleri son ' + (SV_GUVEN_MS / 60000) + ' dk\'da okunamadı; gösterilen saatler eski bir okumadan. Kanallar bu yüzden eski sayılmıyor.">❔ doğrulanamadı' +
        (SONVERI._ok ? ' (son okuma ' + svSure(Math.floor((Date.now() - SONVERI._ok) / 60000)) + ' önce)' : '') + '</span>');
  }
  // Ana sayfayı gizli çerçevede açıp sitenin yazdığı saatleri okur (en fazla 40 sn bekler). Okuyamazsa {} döner.
  function svCerceveOku() {
    return new Promise(res => {
      const f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:900px;border:0;opacity:0;pointer-events:none';
      let bitti = false, iv = 0;
      const t0 = Date.now();
      const son = y => { if (bitti) return; bitti = true; clearInterval(iv); try { f.src = 'about:blank'; } catch (e) {} f.remove(); res(y); };
      iv = setInterval(() => {
        try { const d = f.contentDocument; if (d && d.readyState !== 'loading') { const y = sonVeriAyikla(d); if (Object.keys(y).length) return son(y); } }
        catch (e) { return son({}); }
        if (Date.now() - t0 > 40000) son({});
      }, 1000);
      f.src = BASE + '/';
      document.body.appendChild(f);
    });
  }
  let svSorguVar = true;     // bu sekme okuma yapan sekme mi (Web Locks)
  async function svYenile() {
    sonVeriAl(sonVeriAyikla(document), sayfaTaze());                        // açık sayfa (sorgu yok)
    if (svSorguVar && Date.now() - (SONVERI._f || 0) >= SV_YENILE_MS - 5000) {
      SONVERI._f = Date.now(); ls.set(K_SONVERI, SONVERI);
      if (!(sayfaTaze() && svGuncel())) {                                    // sayfa yeni açıldıysa ve okunduysa gerek yok
        const bekle = 2500 - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
        try { sonVeriAl(await svCerceveOku(), true); } catch (e) {}
      }
    }
    render(); pzRender();
  }
  // Çerçeve okuma tek sekmede; her sekme ekranını 30 sn'de bir tazeler
  if (navigator.locks) navigator.locks.request('uskSonVeriKilit', { ifAvailable: true }, async lock => {
    if (!lock) { svSorguVar = false; return; }
    for (;;) { await svYenile(); await sleep(30000); }
  });
  setInterval(() => {
    if (svSorguVar) return;
    const l = ls.get(K_SONVERI, {});                                        // okuma yapan sekmenin sonuçları
    for (const k in KANALLAR) if (l[k] && (!SONVERI[k] || l[k] > SONVERI[k])) SONVERI[k] = l[k];
    if (l._ok && (!SONVERI._ok || l._ok > SONVERI._ok)) SONVERI._ok = l._ok;
    sonVeriAl(sonVeriAyikla(document), sayfaTaze()); svRender();
  }, 30000);

  // ---------------- Pazarım: kendi karakterinin Sell / Buy pazarı ----------------
  // Sitedeki "Kullanıcının pazarı" filtresinin aynısı (exactUser). Önce Sell pazara bakılır; orada ilan varsa
  // Buy pazar sorgulanmaz (oyunda aynı anda tek pazar açılır). Sell boşsa Buy'a bakılır → kontrol başına 1–2 sorgu.
  // Sorgular, son ilan sorgusundan en az 2,5 sn sonra ve ipucu sorgularıyla aynı sırada gider.
  const PZ_OTO_MS = 5 * 60000;
  const PZ_SATIS_MAX = 100;
  const PZ_EK_MAX = 3;               // 4.19: satışları takip edilen başka kişi sayısı (her biri 5 dk'da 1–2 sorgu)
  const pzYukle = () => Object.assign({ ad: '', oto: false, bildir: true, son: null, satis: [], ekler: [] }, ls.get(K_PAZARIM, {}));
  let PZ = pzYukle();
  let pzCalisiyor = false;
  const pzKaydet = () => ls.set(K_PAZARIM, PZ);
  const adNorm = s => String(s || '').trim().toLowerCase();

  // Liste HTML'indeki pazar satırları (satıcı/alıcı adıyla). Sitenin tekrar eden satırları tek sayılır.
  // out.ham: sitenin döndürdüğü ham satır sayısı (limit dolduysa liste eksik olabilir)
  function pzSatirlar(html) {
    // Geçerli cevapta (sonuç boş olsa da) ilan tablosu bulunur. Tablo yoksa site hata/uyarı sayfası döndürmüştür:
    // "kimse yok" sanılmasın diye hata verilir (4.9)
    if (!/<table/i.test(html)) throw new Error('site beklenmedik cevap verdi (' + String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + ')');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [], gorulen = new Set(); let ham = 0;
    doc.querySelectorAll('tr').forEach(tr => {
      const ib = tr.querySelector('[data-usk-filter-kind="item"]'); if (!ib) return;
      ham++;
      const ub = tr.querySelector('[data-usk-filter-kind="user"]');
      const user = ub ? ub.textContent.trim() : ''; if (!user) return;
      const loc = tr.querySelector('.item-properties');
      const tds = tr.querySelectorAll('td'); const sp = tds[3] && tds[3].querySelector('span');
      const price = sp ? +sp.textContent.replace(/\D/g, '') : 0; if (!price) return;
      const ch = ((tds[4] && tds[4].textContent) || '').toUpperCase().replace(/\s+/g, '');
      const it = { user, id: ib.getAttribute('data-filter-id') || '', ad: ib.textContent.trim(), price, ch,
        loc: loc ? (+loc.dataset.x) + ',' + (+loc.dataset.z) : '-' };
      const k = user + '|' + it.id + '|' + it.price + '|' + it.ch;
      if (gorulen.has(k)) return; gorulen.add(k);
      out.push(it);
    });
    out.ham = ham;
    return out;
  }

  async function pzCek(ad, mt) {
    const html = await liste({ exactUser: ad, searchType: 1, merchantType: mt, orderType: 0, serverType: FAMILY_TYPE, limitType: 96 });
    return pzSatirlar(html).filter(it => adNorm(it.user) === adNorm(ad));             // sadece tam bu karakter
  }

  // Bir kullanıcının açık pazarı: önce Sell, Sell'de ilan varsa Buy sorgulanmaz → 1–2 sorgu.
  // İpucu sorgularıyla aynı sırada ve son ilan sorgusundan en az 2,5 sn sonra gider. Hata olursa fırlatır.
  function pzCekHepsi(ad) {
    const is = tipKuyruk.then(async () => {
      let mt = 0, items = [];
      for (const m of [0, 1]) {
        const bekle = 2500 - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
        items = await pzCek(ad, m); mt = m;
        if (items.length) break;
      }
      return { mt: items.length ? mt : null, items };
    });
    tipKuyruk = is.catch(() => {});
    return is;
  }

  // adVer: kontrol edilecek tam ad (otomatik kontrol, Telegram). Verilmezse kutudaki yazı kullanılır:
  // kayıtlı karakterden farklıysa ad ya da parçası sayılır ve sitede kısmi kullanıcı araması yapılır (4.8, Telegram'daki gibi).
  async function pzKontrol(elle, adVer) {
    let ad = (adVer || $('uskPzAd').value || '').trim();
    if (!ad) { $('uskPzDurum').textContent = 'Önce karakter adını yaz.'; return; }
    if (pzCalisiyor) return;
    pzCalisiyor = true; $('uskPzKontrol').disabled = true;
    try {
      if (!adVer && adNorm(ad) !== adNorm(PZ.ad)) {
        if (adNorm(ad).length < 3) { $('uskPzDurum').textContent = 'Kullanıcı adını ya da en az 3 harfini yaz.'; return; }
        $('uskPzDurum').textContent = 'Aranıyor...';
        const r = await tgkAraOnbellek(ad);
        const b = tgkEslesen(r, ad);
        if (!b.secilen) {
          if (b.adlar.length) pzListeGoster(ad, r, b.adlar);
          else { const sg = tgkSonGorulme(ad); $('uskPzDurum').textContent = '"' + ad + '" geçen, pazarı açık kullanıcı bulunamadı. Site pazarı oyundan 0–4 dk gecikmeyle alır.' + (sg ? ' ' + sg.replace(/\n/g, ' ') + ' Pazarını kapatmış ya da yeniden kuruyor olabilir.' : ''); }
          return;
        }
        const isim = b.secilen;
        $('uskPzAd').value = isim;
        if (adNorm(isim) !== adNorm(PZ.ad)) { PZ.ad = isim; PZ.son = null; pzKaydet(); }   // başka karakter: eski karşılaştırma geçersiz
        const hazir = tgkAramadan(r, isim);
        if (hazir) { pzSonuc(isim, hazir.mt, hazir.items); return; }                       // arama sonucu eksiksiz: tekrar sorgu yok
        ad = isim;
      } else if (adNorm(ad) !== adNorm(PZ.ad)) { PZ.ad = ad; PZ.son = null; }
      $('uskPzDurum').textContent = 'Kontrol ediliyor...';
      const r = await pzCekHepsi(ad); pzSonuc(ad, r.mt, r.items);
    }
    catch (e) { $('uskPzDurum').textContent = 'Hata: ' + e.message; }
    finally { pzCalisiyor = false; $('uskPzKontrol').disabled = false; }
  }

  // Kısmi aramada birden fazla kişi eşleşti: tıklanabilir ad listesi (tıklayınca siteye tekrar sorulmaz)
  function pzListeGoster(terim, r, adlar) {
    const sirali = tgkSirala(adlar, terim);
    $('uskPzDurum').innerHTML = '🔎 "' + esc(terim) + '" ile eşleşen ' + adlar.length + ' kullanıcı, hangisi? ' +
      sirali.slice(0, 30).map(a => { const u = r.kul[a];
        return '<span data-pzad="' + esc(a) + '" style="cursor:pointer;color:#fbbf24;text-decoration:underline">' + esc(a) + '</span>' +
          '<span style="color:#6b7280;margin:0 10px 0 3px">(' + (u[0].length ? 'Sell ' + u[0].length : 'Buy ' + u[1].length) + ')</span>'; }).join('') +
      (sirali.length > 30 ? '<span style="color:#6b7280">… ve ' + (sirali.length - 30) + ' kişi daha (daha uzun yaz)</span>' : '');
  }

  // Önceki kontrolle karşılaştır: aynı pazar hâlâ açıksa eksilen itemler satıldı (Buy'da: alındı) sayılır
  // o: önceki kontrol { t, mt, items }. kim: başka kişinin satışıysa onun adı (4.19), kendi satışında boş.
  function pzKarsilastir(o, mt, items, now, kim) {
    const yeniler = [];
    if (o && mt != null && o.mt === mt && o.items.length) {
      const kalan = {};
      items.forEach(it => { const k = it.id + '|' + it.price; kalan[k] = (kalan[k] || 0) + 1; });
      o.items.forEach(it => {
        const k = it.id + '|' + it.price;
        if (kalan[k]) { kalan[k]--; return; }
        const s = { t: now, mt, ad: it.ad, id: it.id, price: it.price, ch: it.ch, onceki: o.t };
        if (kim) s.kim = kim;
        PZ.satis.push(s); yeniler.push(s);
      });
      if (PZ.satis.length > PZ_SATIS_MAX) PZ.satis = PZ.satis.slice(-PZ_SATIS_MAX);
    }
    return yeniler;
  }

  function pzSonuc(ad, mt, items) {
    const now = Date.now();
    const yeniler = pzKarsilastir(PZ.son, mt, items, now);
    PZ.son = { t: now, mt, items, ad };
    pzKaydet(); pzRender();
    if (yeniler.length && PZ.bildir) pzBildir(ad, yeniler);
  }

  function pzBildir(ad, list) {
    const fiil = list[0].mt === 1 ? 'aldın' : 'sattın';
    const top = list.reduce((a, s) => a + s.price, 0);
    const satirlar = list.map(s => s.ad + ' — ' + fmt(s.price) + (s.mt === 0 ? ' (vergi sonrası ' + fmt(net(s.price)) + ')' : '')).join('\n');
    if (AYAR.ses !== false) try {
      if (audioCtx && audioCtx.state === 'running') [0, 0.18].forEach(t => {
        const os = audioCtx.createOscillator(), g = audioCtx.createGain();
        os.frequency.value = 990; g.gain.value = 0.15; os.connect(g); g.connect(audioCtx.destination);
        os.start(audioCtx.currentTime + t); os.stop(audioCtx.currentTime + t + 0.12);
      });
    } catch (e) {}
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted')
        new Notification('Pazarım: ' + list.length + ' item ' + fiil, { body: satirlar + '\nToplam ' + fmt(top) });
    } catch (e) {}
    if (TG.acik && TG.token && TG.chat)
      tgGonder('💰 PAZARIM — ' + ad + '\n' + list.length + ' item ' + fiil + ' (' + (list[0].mt === 1 ? 'Buy' : 'Sell') + ' pazar)\n\n' + satirlar + '\n\nToplam ' + fmt(top))
        .catch(e => { $('uskUyari').textContent = 'Telegram hatası: ' + e.message; });
  }

  function pzRender() {
    $('uskPazarimBtn').textContent = 'Pazarım' + (PZ.son && PZ.son.mt != null ? ' (' + PZ.son.items.length + ')' : '');
    $('uskPzAd').value = $('uskPzAd').value || PZ.ad || '';
    $('uskPzOto').checked = !!PZ.oto; $('uskPzBildir').checked = PZ.bildir !== false;
    if ($('uskPazarim').style.display === 'none') return;
    const s = PZ.son;
    const kk = k => (k ? ' <span style="color:#60a5fa;font-size:11px">' + kisa(k) + '</span>' : '');
    if (!s) { $('uskPzTablo').innerHTML = ''; }
    else if (s.mt == null) {
      $('uskPzDurum').innerHTML = '⚪ <b>' + esc(s.ad) + '</b> için açık pazar bulunamadı (Sell ve Buy boş). <span style="color:#6b7280">Son kontrol ' + saat(s.t) +
        '. Site pazarı oyundan 0–4 dk gecikmeyle alır.</span>';
      $('uskPzTablo').innerHTML = '';
    } else {
      const sell = s.mt === 0, top = s.items.reduce((a, i) => a + i.price, 0);
      const chs = [...new Set(s.items.map(i => i.ch))], locs = [...new Set(s.items.map(i => i.loc))];
      $('uskPzDurum').innerHTML = (sell ? '🟢 <b>SELL pazarın açık</b>' : '🔵 <b>BUY pazarın açık</b>') + ' — ' + chs.map(uzun).join(', ') + ' @ ' + locs.join(' / ') +
        ' — <b>' + s.items.length + '</b> item, toplam <b>' + fmt(top) + '</b>' +
        (sell ? ' <span style="color:#9ca3af">(hepsi satılırsa vergi sonrası ' + fmt(net(top)) + ')</span>' : '') +
        ' <span style="color:#6b7280">· son kontrol ' + saat(s.t) + '</span>' +
        chs.filter(svEski).map(k => '<div style="margin-top:3px;color:#f87171;font-weight:700">⚠️ ' + svUyariMetin(k).replace('fiyatları', 'pazar listesi') + '</div>').join('');
      let h = '<tr style="color:#9ca3af;text-align:left"><th style="padding:3px 0">Item</th><th style="text-align:right">' + (sell ? 'Satış fiyatın' : 'Alış fiyatın') + '</th>' +
        '<th style="text-align:right">' + (sell ? 'Vergi sonrası' : '') + '</th><th style="padding-left:12px">Piyasa (takip listesinden)</th></tr>';
      s.items.forEach(i => {
        // Takip listesindeki itemse, tablodaki (0,0 ayıklanmış) en ucuz Sell / en yüksek Buy ile kıyasla (ek sorgu yok)
        let pi = '<span style="color:#6b7280">takip listesinde değil</span>';
        const st = state[i.id];
        if (st && st.rows) {
          const r = st.rows, ks = Object.keys(r);
          if (sell) {
            const en = ks.filter(k => r[k].sell != null).sort((a, b) => r[a].sell - r[b].sell)[0];
            pi = en == null ? '<span style="color:#6b7280">sell ilanı yok</span>'
              : i.price <= r[en].sell ? '<span style="color:#4ade80">✓ en ucuz sensin</span>'
              : '<span style="color:#f87171">en ucuz ' + fmt(r[en].sell) + kk(en) + ' — senden ' + fmt(i.price - r[en].sell) + ' ucuz</span>';
          } else {
            const en = ks.filter(k => r[k].buy != null).sort((a, b) => r[b].buy - r[a].buy)[0];
            pi = en == null ? '<span style="color:#6b7280">buy ilanı yok</span>'
              : i.price >= r[en].buy ? '<span style="color:#4ade80">✓ en yüksek alıcı sensin</span>'
              : '<span style="color:#f87171">en yüksek ' + fmt(r[en].buy) + kk(en) + ' — senden ' + fmt(r[en].buy - i.price) + ' yüksek</span>';
          }
        }
        h += '<tr style="border-top:1px solid #3b2a10"><td style="padding:3px 0">' + esc(i.ad) + kk(i.ch) + '</td>' +
          '<td style="text-align:right;font-weight:700">' + fmt(i.price) + '</td>' +
          '<td style="text-align:right;color:#9ca3af">' + (sell ? fmt(net(i.price)) : '') + '</td>' +
          '<td style="padding-left:12px">' + pi + '</td></tr>';
      });
      $('uskPzTablo').innerHTML = h;
    }
    const gs = PZ.satis.slice().reverse().slice(0, 20);
    $('uskPzGecmis').innerHTML = gs.length
      ? '<b>Satılanlar / alınanlar</b> <span style="color:#6b7280">(pazar açıkken listeden eksilenler; elle kaldırdıkların da burada görünür)</span>' +
        '<button id="uskPzSil" style="' + btn + ';background:#4b5563;padding:1px 8px;margin-left:8px">Temizle</button>' +
        '<table style="width:100%;border-collapse:collapse;margin-top:3px;color:#e5e7eb;font:inherit">' + gs.map(x =>
          '<tr style="border-top:1px solid #3b2a10"><td style="padding:2px 0;white-space:nowrap;color:#9ca3af">' + tarihSaat(x.onceki) + '–' + saat(x.t).slice(0, 5) + '</td>' +
          '<td>' + (x.kim ? '<span style="color:#fbbf24">👤 ' + esc(x.kim) + '</span> ' + (x.mt === 1 ? 'aldı' : 'sattı') : x.mt === 1 ? '🔵 alındı' : '💰 satıldı') + '</td><td>' + esc(x.ad) + kk(x.ch) + '</td>' +
          '<td style="text-align:right;font-weight:700">' + fmt(x.price) + '</td>' +
          '<td style="text-align:right;color:#9ca3af">' + (x.mt === 0 ? 'eline ' + fmt(net(x.price)) : '') + '</td></tr>').join('') + '</table>'
      : (PZ.son ? '<span style="color:#6b7280">Henüz satış görülmedi. Kontrol ettikçe pazarından eksilen itemler burada listelenir.</span>' : '');
    const sil = box.querySelector('#uskPzSil');
    if (sil) sil.onclick = () => { PZ.satis = []; pzKaydet(); pzRender(); };
    pzEkRender();
  }

  $('uskPazarimBtn').onclick = () => {
    const p = $('uskPazarim'); p.style.display = p.style.display === 'none' ? '' : 'none'; pzRender();
  };
  $('uskPzKontrol').onclick = () => { sesAc(); pzKontrol(true); };
  $('uskPzAd').addEventListener('keydown', e => { if (e.key === 'Enter') pzKontrol(true); });
  $('uskPzDurum').addEventListener('click', e => {
    const x = e.target.closest && e.target.closest('[data-pzad]'); if (!x) return;
    $('uskPzAd').value = x.getAttribute('data-pzad'); pzKontrol(true);
  });
  $('uskPzOto').onchange = () => { PZ.oto = $('uskPzOto').checked; pzKaydet(); if (PZ.oto) pzOtoKur(); };
  $('uskPzBildir').onchange = () => { PZ.bildir = $('uskPzBildir').checked; pzKaydet(); };

  // ---------------- 4.19: başka kişinin pazar satışları ----------------
  // Pazarım'daki satış takibinin aynısı, en fazla PZ_EK_MAX kişi için. "5 dk'da bir otomatik" açıkken her kişi 5 dk'da bir
  // kontrol edilir (kişi başı 1–2 sorgu; diğer sorgularla aynı sırada, aralarında ≥2,5 sn). Pazarından bir item eksilince
  // o kişiye Telegram'dan yazılır: Chat ID girilmişse özelden, girilmemişse Telegram ayarlarındaki sohbete (grup).
  // Bu bilgisayarda ses / Chrome bildirimi çıkmaz; satış Pazarım geçmişinde kişinin adıyla görünür.
  const K_TG_OZEL = 'uskTakipTgOzel';   // bota özelden en son yazan (Chat ID bulmak için)
  const pzEkBul = ad => (PZ.ekler || []).find(e => adNorm(e.ad) === adNorm(ad));
  const pzEkCalisan = new Set();

  async function pzEkKontrol(ad) {
    const k = adNorm(ad);
    if (pzEkCalisan.has(k) || !pzEkBul(ad)) return;
    pzEkCalisan.add(k);
    pzEkBul(ad).kt = Date.now(); pzKaydet(); pzEkRender();
    try {
      const r = await pzCekHepsi(pzEkBul(ad) ? pzEkBul(ad).ad : ad);
      pzEkSonuc(ad, r.mt, r.items);
    } catch (err) {
      const e = pzEkBul(ad); if (e) { e.hata = err.message; pzKaydet(); pzEkRender(); }
    } finally { pzEkCalisan.delete(k); pzEkRender(); }
  }

  function pzEkSonuc(ad, mt, items) {
    const e = pzEkBul(ad); if (!e) return;
    const now = Date.now();
    const yeniler = pzKarsilastir(e.son, mt, items, now, e.ad);
    e.son = { t: now, mt, items }; e.kt = now; delete e.hata;
    pzKaydet(); pzRender();
    if (yeniler.length) pzEkBildir(e.ad, yeniler);
  }

  function pzEkMetin(ad, list) {
    const sell = list[0].mt !== 1, top = list.reduce((a, s) => a + s.price, 0);
    return '💰 PAZAR — ' + ad + '\n' + list.length + ' item ' + (sell ? 'sattın' : 'aldın') + ' (' + (sell ? 'Sell' : 'Buy') + ' pazar)\n\n' +
      list.map(s => s.ad + ' — ' + fmt(s.price) + (sell ? ' (vergi sonrası ' + fmt(net(s.price)) + ')' : '')).join('\n') +
      '\n\nToplam ' + fmt(top) + (sell ? ' (eline ' + fmt(net(top)) + ')' : '') +
      '\n🕒 ' + saatKisa(list[0].onceki) + '–' + saatKisa(list[0].t) + ' arasında';
  }

  async function pzEkBildir(ad, list) {
    const e = pzEkBul(ad); if (!e || !TG.token) return;
    const hedef = e.chat || TG.chat; if (!hedef) return;
    const metin = pzEkMetin(e.ad, list);
    try { await tgkGonder(hedef, metin); }
    catch (err) {
      const e2 = pzEkBul(ad); if (e2) { e2.hata = 'Telegram: ' + err.message; pzKaydet(); pzEkRender(); }
      // Özelden gidemediyse (ör. kişi bota hiç /start yazmadı) gruba yaz, kaybolmasın
      if (e.chat && TG.chat && String(e.chat) !== String(TG.chat))
        tgkGonder(TG.chat, metin + '\n\n(' + e.ad + ' kişisine özelden gönderilemedi: ' + err.message + ')').catch(() => {});
    }
  }

  // 4.24: eklenen kişinin pazarındaki itemler (son kontrolden; ek sorgu yok). Durum yazısına tıklayınca gizlenir/açılır.
  function pzEkItemler(e) {
    const s = e.son;
    if (e.gizle || e.hata || !s || s.mt == null || !s.items.length) return '';
    const sell = s.mt === 0, kk = k => (k ? ' <span style="color:#60a5fa;font-size:11px">' + kisa(k) + '</span>' : '');
    const chs = [...new Set(s.items.map(x => x.ch))], locs = [...new Set(s.items.map(x => x.loc))];
    let h = '<tr><td colspan="5" style="padding:2px 0 3px 18px"><table style="width:100%;border-collapse:collapse;color:#e5e7eb;font:inherit;background:#150f06">' +
      '<tr style="color:#9ca3af;text-align:left"><th style="padding:2px 6px;font-weight:400">' + chs.map(uzun).join(', ') + ' @ ' + esc(locs.join(' / ')) + '</th>' +
      '<th style="text-align:right;font-weight:400">' + (sell ? 'Satış fiyatı' : 'Alış fiyatı') + '</th><th style="text-align:right;font-weight:400">' + (sell ? 'Vergi sonrası' : '') + '</th>' +
      '<th style="padding-left:12px;font-weight:400">Piyasa (takip listesinden)</th></tr>';
    s.items.forEach(x => {
      const p = pzPiyasa(x, sell);
      const pi = !p ? '<span style="color:#6b7280">' + (state[x.id] ? (sell ? 'sell ilanı yok' : 'buy ilanı yok') : 'takip listesinde değil') + '</span>'
        : !p.geride ? '<span style="color:#4ade80">✓ ' + (sell ? 'en ucuz' : 'en yüksek alıcı') + '</span>'
        : '<span style="color:#f87171">' + (sell ? 'en ucuz ' : 'en yüksek ') + fmt(p.fiyat) + kk(p.ch) + ' — ' + fmt(p.fark) + (sell ? ' daha ucuz' : ' daha yüksek') + '</span>';
      h += '<tr style="border-top:1px solid #3b2a10"><td style="padding:2px 6px">' + esc(x.ad) + kk(x.ch) + '</td>' +
        '<td style="text-align:right;font-weight:700">' + fmt(x.price) + '</td>' +
        '<td style="text-align:right;color:#9ca3af">' + (sell ? fmt(net(x.price)) : '') + '</td>' +
        '<td style="padding-left:12px">' + pi + '</td></tr>';
    });
    return h + '</table></td></tr>';
  }

  function pzEkRender() {
    const t = $('uskPzEkTablo'); if (!t) return;
    const L = PZ.ekler || [];
    const kb = (veri, i, yazi, renk, ipucu) => '<button data-' + veri + '="' + i + '" title="' + ipucu + '" style="' + btn + ';background:' + renk + ';padding:1px 8px;margin-left:4px">' + yazi + '</button>';
    let h = L.map((e, i) => {
      const s = e.son;
      const durum = e.hata ? '<span style="color:#f87171">⚠️ ' + esc(e.hata) + '</span>'
        : pzEkCalisan.has(adNorm(e.ad)) ? '<span style="color:#9ca3af">kontrol ediliyor...</span>'
        : !s ? '<span style="color:#6b7280">henüz kontrol edilmedi</span>'
        : s.mt == null ? '⚪ pazar kapalı'
        : '<span data-pzek-ac="' + i + '" title="İtemleri ' + (e.gizle ? 'göster' : 'gizle') + '" style="cursor:pointer;white-space:nowrap">' + (e.gizle ? '▸ ' : '▾ ') +
          (s.mt === 0 ? '🟢 Sell' : '🔵 Buy') + ' açık · <u>' + s.items.length + ' item</u> · ' + fmt(s.items.reduce((a, x) => a + x.price, 0)) + '</span>';
      const bugun = PZ.satis.filter(x => x.kim && adNorm(x.kim) === adNorm(e.ad) && x.mt !== 1 && bugunMu(x.t));
      return '<tr style="border-top:1px solid #3b2a10"><td colspan="5" style="padding:3px 0"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px">' +
        '<b style="white-space:nowrap">👤 ' + esc(e.ad) + '</b>' +
        '<span style="color:#9ca3af;white-space:nowrap">' + (e.chat ? '✈️ özelden' : '✈️ gruba') + '</span>' +
        '<span>' + durum + (s && !e.hata ? ' <span style="color:#6b7280">· ' + saatKisa(s.t) + '</span>' : '') + '</span>' +
        (bugun.length ? '<span style="color:#fbbf24;white-space:nowrap">bugün ' + bugun.length + ' satış · ' + fmt(bugun.reduce((a, x) => a + x.price, 0)) + '</span>' : '') +
        '<span style="margin-left:auto;white-space:nowrap">' + kb('pzek-kontrol', i, 'Kontrol', '#b45309', 'Şimdi kontrol et (1–2 sorgu)') +
        kb('pzek-test', i, 'Test', '#0284c7', 'Bu kişiye Telegram\'dan örnek mesaj gönder') + kb('pzek-sil', i, 'Sil', '#4b5563', 'Takipten çıkar') + '</span></div></td></tr>' +
        pzEkItemler(e);
    }).join('');
    const uyari = [];
    if (L.length && !PZ.oto) uyari.push('⚠️ "5 dk\'da bir otomatik" kapalı: satışlar ancak Kontrol\'e basınca görülür, Telegram\'a otomatik yazılmaz.');
    if (L.length && !(TG.token && TG.chat) && L.some(e => !e.chat || !TG.token)) uyari.push('⚠️ Telegram ayarı eksik (bot token / Chat ID): mesaj gönderilemez.');
    if (!L.length) uyari.push('<span style="color:#6b7280">Arkadaşının karakterini ekle: pazarında bir şey satılınca ona Telegram\'dan yazarım (5 dk\'da bir kontrol, kişi başı 1–2 sorgu). En fazla ' + PZ_EK_MAX + ' kişi.</span>');
    h += uyari.map(u => '<tr><td colspan="5" style="color:#fbbf24;padding-top:3px">' + u + '</td></tr>').join('');
    t.innerHTML = h;
  }

  async function pzEkEkle(adVer) {
    const yazi = (adVer || $('uskPzEkAd').value || '').trim();
    const chat = $('uskPzEkChat').value.trim();
    const sonuc = $('uskPzEkSonuc');
    if (!yazi) { sonuc.textContent = 'Karakter adını ya da en az 3 harfini yaz.'; return; }
    if (chat && !/^-?\d{3,20}$/.test(chat)) { sonuc.textContent = 'Chat ID sadece rakamlardan oluşur (grupsa başında - olur). Bilmiyorsan boş bırak ya da Bul\'a bas.'; return; }
    if (!adVer && adNorm(yazi).length < 3) { sonuc.textContent = 'Kullanıcı adını ya da en az 3 harfini yaz.'; return; }
    let isim = yazi, hazir = null;
    if (!adVer && !pzEkBul(yazi)) {
      sonuc.textContent = 'Aranıyor...';
      try {
        const r = await tgkAraOnbellek(yazi), b = tgkEslesen(r, yazi);
        if (!b.secilen) {
          sonuc.innerHTML = b.adlar.length
            ? '🔎 "' + esc(yazi) + '" ile eşleşen ' + b.adlar.length + ' kullanıcı, hangisi? ' + tgkSirala(b.adlar, yazi).slice(0, 30).map(a =>
                '<span data-pzekad="' + esc(a) + '" style="cursor:pointer;color:#fbbf24;text-decoration:underline;margin-right:10px">' + esc(a) + '</span>').join('')
            : '"' + esc(yazi) + '" geçen, pazarı açık kullanıcı bulunamadı (pazarı kapalıysa aramada çıkmaz). ' +
              '<span data-pzekad="' + esc(yazi) + '" style="cursor:pointer;color:#fbbf24;text-decoration:underline">Tam adı "' + esc(yazi) + '" ise yine de ekle</span>';
          return;
        }
        isim = b.secilen; hazir = tgkAramadan(r, isim);
      } catch (e) { sonuc.textContent = 'Hata: ' + e.message; return; }
    }
    if (PZ.ad && adNorm(isim) === adNorm(PZ.ad)) { sonuc.textContent = isim + ' senin Pazarım karakterin, yukarıda zaten takip ediliyor.'; return; }
    let e = pzEkBul(isim);
    if (!e && (PZ.ekler || []).length >= PZ_EK_MAX) { sonuc.textContent = 'En fazla ' + PZ_EK_MAX + ' kişi eklenebilir. Önce birini sil.'; return; }
    $('uskPzEkAd').value = ''; $('uskPzEkChat').value = '';
    if (e) {                                                          // zaten ekli: sadece Telegram hedefi güncellenir, sorgu yok
      e.chat = chat; delete e.hata; pzKaydet(); pzRender();
      sonuc.textContent = '✓ ' + e.ad + ' güncellendi: satışları ' + (chat ? 'özelden (Chat ID ' + chat + ')' : 'Telegram grubuna') + ' bildirilecek.';
      return;
    }
    PZ.ekler = (PZ.ekler || []).concat([e = { ad: isim, chat }]);
    const otoAcildi = !PZ.oto; PZ.oto = true;
    pzKaydet();
    sonuc.textContent = '✓ ' + isim + ' eklendi: satışları ' + (chat ? 'özelden (Chat ID ' + chat + ')' : 'Telegram grubuna') + ' bildirilecek.' +
      (otoAcildi ? ' "5 dk\'da bir otomatik" açıldı.' : '') + ' İlk kontrol pazarındaki itemleri kaydeder, sonraki kontrollerde eksilenler satış sayılır.';
    pzRender(); pzOtoKur();
    if (hazir) pzEkSonuc(isim, hazir.mt, hazir.items); else pzEkKontrol(isim);
  }

  $('uskPzEkEkle').onclick = () => pzEkEkle();
  $('uskPzEkAd').addEventListener('keydown', ev => { if (ev.key === 'Enter') pzEkEkle(); });
  $('uskPzEkSonuc').addEventListener('click', ev => {
    const x = ev.target.closest && ev.target.closest('[data-pzekad]'); if (x) pzEkEkle(x.getAttribute('data-pzekad'));
  });
  $('uskPzEkTablo').addEventListener('click', async ev => {
    const ac = ev.target.closest && ev.target.closest('[data-pzek-ac]');
    if (ac) { const e = (PZ.ekler || [])[+ac.getAttribute('data-pzek-ac')]; if (e) { e.gizle = !e.gizle; pzKaydet(); pzEkRender(); } return; }
    const b = ev.target.closest && ev.target.closest('button'); if (!b) return;
    const L = PZ.ekler || [];
    const i = +(b.getAttribute('data-pzek-kontrol') || b.getAttribute('data-pzek-test') || b.getAttribute('data-pzek-sil'));
    const e = L[i]; if (!e) return;
    const sonuc = $('uskPzEkSonuc');
    if (b.hasAttribute('data-pzek-sil')) {
      PZ.ekler = L.filter(x => x !== e); pzKaydet(); pzRender(); sonuc.textContent = e.ad + ' takipten çıkarıldı.';
    } else if (b.hasAttribute('data-pzek-kontrol')) {
      delete e.hata; pzEkKontrol(e.ad);
    } else {
      const hedef = e.chat || TG.chat;
      if (!TG.token || !hedef) { sonuc.textContent = 'Önce Telegram ayarlarında bot token ve Chat ID gir.'; return; }
      sonuc.textContent = 'Gönderiliyor...';
      try {
        await tgkGonder(hedef, '✅ USKO Pazar takip: ' + e.ad + ' pazarında bir şey satılınca buraya yazacağım. Örnek:\n\n' +
          pzEkMetin(e.ad, [{ mt: 0, ad: 'Örnek Item (+7)', price: 12500000, onceki: Date.now() - 300000, t: Date.now() }]));
        delete e.hata; pzKaydet(); pzEkRender();
        sonuc.textContent = 'Test mesajı ' + (e.chat ? e.ad + ' kişisine özelden' : 'gruba') + ' gönderildi.';
      } catch (err) {
        sonuc.textContent = 'Gönderilemedi: ' + err.message + (e.chat ? ' (O kişi bota özelden /start yazmamış olabilir.)' : '');
      }
    }
  });
  // Chat ID bul: o kişi bota özelden /start yazar; dinleyici (hangi sekmede çalışıyorsa) bunu kaydeder.
  // Dinleyici kapalıysa Telegram'daki bekleyen mesajlara doğrudan bakılır.
  $('uskPzEkBul').onclick = async () => {
    const sonuc = $('uskPzEkSonuc'); sonuc.textContent = 'Aranıyor...';
    try {
      let o = ls.get(K_TG_OZEL, null);
      if (!o || Date.now() - o.t > 15 * 60000) {
        o = null;
        if (TG.token) {
          if (tgPollAbort) { tgPollAbort.abort(); await sleep(500); }
          const up = await tgApi('getUpdates', {});
          const m = up.map(u => u.message).filter(m => m && m.chat && m.chat.type === 'private' && String(m.chat.id) !== String(TG.chat)).pop();
          if (m) o = tgOzelKaydet(m);
        }
      }
      if (!o) { sonuc.textContent = 'Bulunamadı. O kişi Telegram\'da botuna' + (tgBenimAd ? ' (@' + tgBenimAd + ')' : '') + ' özelden /start yazsın, sonra tekrar Bul\'a bas.'; return; }
      $('uskPzEkChat').value = o.id;
      sonuc.textContent = 'Bulundu: ' + (o.ad || '?') + ' — Chat ID ' + o.id + ' (' + saatKisa(o.t) + '\'de yazmış). Doğru kişiyse karakter adını yazıp Ekle\'ye bas.';
    } catch (err) { sonuc.textContent = 'Hata: ' + err.message; }
  };
  function tgOzelKaydet(m) {
    const c = m.chat, o = { id: String(c.id), ad: [c.first_name, c.last_name].filter(Boolean).join(' ') + (c.username ? ' @' + c.username : ''), t: (m.date * 1000) || Date.now() };
    ls.set(K_TG_OZEL, o);
    return o;
  }

  // Otomatik kontrol: 5 dk'da bir, sadece tek sekmede (Web Locks) — birden çok sekme açıksa çift sorgu atılmaz
  let pzOtoVar = false;
  function pzOtoKur() {
    if (pzOtoVar) return; pzOtoVar = true;
    const dongu = async () => {
      while (PZ.oto) {
        if (PZ.ad && !pzCalisiyor && (!PZ.son || Date.now() - PZ.son.t >= PZ_OTO_MS - 5000)) await pzKontrol(false, PZ.ad).catch(() => {});
        for (const e of (PZ.ekler || []).slice()) {                    // 4.19: eklenen kişiler, aynı 5 dk aralıkla
          if (!PZ.oto) break;
          if (!e.kt || Date.now() - e.kt >= PZ_OTO_MS - 5000) await pzEkKontrol(e.ad).catch(() => {});
        }
        await sleep(30000);
      }
      pzOtoVar = false;
    };
    if (navigator.locks) navigator.locks.request('uskPazarimKilit', { ifAvailable: true }, lock => (lock ? dongu() : (pzOtoVar = false)));
    else dongu();
  }

  // ---------------- Telegram'dan pazar sorgusu (4.6, kısmi ad 4.7) ----------------
  // Bota bir kullanıcı adı ya da parçası yazılınca (özel sohbette "caraxes" ya da "/caraxes", grupta "/caraxes" ya da "/pazar Ad")
  // sitede kısmi kullanıcı araması yapılır: tek kişi eşleşirse (ya da tam ad varsa) pazarı, birden fazlaysa dokunulabilir ad listesi gönderilir.
  // Telegram'ın "uzun bekleme" yöntemiyle dinlenir: Telegram'a tek bağlantı ~25 sn açık kalır, mesaj gelince hemen döner.
  // Her yeni arama siteye 2 sorgu atar (Sell + Buy kısmi arama), ipucu/Pazarım sorgularıyla aynı sırada ve aralarında ≥2,5 sn.
  // Aynı arama 1 dk içinde tekrarlanırsa ya da listeden ada dokunulursa siteye gidilmez.
  // Sadece panelde kayıtlı Chat ID'den gelen mesajlara cevap verilir. Dinleme tek sekmede çalışır (Web Locks);
  // o sekme kapanırsa açık kalan başka bir uskopazar sekmesi devralır.
  const TGK_BEKLE_SN = 25;           // getUpdates uzun bekleme süresi (sn)
  const TGK_ESKI_SN = 300;           // bundan eski mesajlar (sekme kapalıyken yazılanlar) cevapsız atlanır
  const TGK_TAZE_MS = 60000;         // aynı ad bu süre içinde tekrar sorulursa siteye sorgu atılmaz
  const TGK_AD = /^[\p{L}\p{N}_.\-\[\]]{1,24}$/u;   // kullanıcı adı ya da parçası: tek kelime
    let tgPollAbort = null, tgSonGelen = null, tgkVar = false, tgBenimAd = '';
  const tgkDurumYaz = t => { const e = $('uskTgKomutDurum'); if (e) e.textContent = t; };
  const saatKisa = t => (t ? new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '-');
  const bugunMu = t => new Date(t).toDateString() === new Date().toDateString();

  // Pazardaki item, takip listesindeki (0,0 ayıklanmış) piyasa fiyatına göre geride mi? (ek sorgu yok)
  function pzPiyasa(i, sell) {
    const st = state[i.id]; if (!st || !st.rows) return null;
    const r = st.rows, ks = Object.keys(r);
    if (sell) {
      const en = ks.filter(k => r[k].sell != null).sort((a, b) => r[a].sell - r[b].sell)[0];
      return en == null ? null : { fiyat: r[en].sell, ch: en, geride: i.price > r[en].sell, fark: i.price - r[en].sell };
    }
    const en = ks.filter(k => r[k].buy != null).sort((a, b) => r[b].buy - r[a].buy)[0];
    return en == null ? null : { fiyat: r[en].buy, ch: en, geride: i.price < r[en].buy, fark: r[en].buy - i.price };
  }

  // ad: yazılan kullanıcı adı, r: { t, mt, items }, kendi: Pazarım'da kayıtlı karakter mi
  function tgkPazarMesaj(ad, r, kendi) {
    let o = '💰 ' + ad + ' — PAZAR (' + saatKisa(r.t) + ')';
    sonVeriAl(sonVeriAyikla(document), sayfaTaze());
    const chs0 = r.mt == null ? [] : [...new Set(r.items.map(i => i.ch))];
    // En üstte: pazarın olduğu serverin sitedeki son veri saati (4.13); pazar yoksa tüm Atlas kanalları
    if (chs0.length) o = chs0.map(k => '🕒 Site ' + uzun(k) + ' son veri: ' + svTgSatir(k).replace(/^\S+ /, '')).join('\n') +
      chs0.filter(svEski).map(k => '\n⚠️ Site ' + uzun(k) + ' verisini ' + svSure(svDk(k)) + '\'dır güncellemiyor, liste eski olabilir.').join('') + '\n\n' + o;
    else if (Object.keys(KANALLAR).some(k => SONVERI[k])) o = '🕒 Site son veri: ' + Object.keys(KANALLAR).map(k => kisa(k) + ' ' + svSaat(k) + (svEski(k) ? '⚠️' : '')).join(' · ') + '\n\n' + o;
    if (r.mt == null) o += '\n⚪ Açık pazar yok (Sell ve Buy boş).\nSite pazarı oyundan 0–4 dk gecikmeyle alır.';
    else {
      const sell = r.mt === 0, top = r.items.reduce((a, i) => a + i.price, 0);
      const chs = chs0, locs = [...new Set(r.items.map(i => i.loc))];
      o += '\n' + (sell ? '🟢 SELL' : '🔵 BUY') + ' pazar açık · ' + chs.map(uzun).join(', ') + ' @ ' + locs.join(' / ') +
        '\n' + r.items.length + ' item · toplam ' + fmt(top) + (sell ? ' (vergi sonrası ' + fmt(net(top)) + ')' : '') + '\n';
      r.items.forEach(i => {
        const p = pzPiyasa(i, sell);
        o += '\n• ' + i.ad + (chs.length > 1 ? ' ' + kisa(i.ch) : '') + ' — ' + fmt(i.price) +
          (!p ? '' : p.geride
            ? ' ⚠️ ' + (sell ? 'en ucuz ' : 'en yüksek ') + fmt(p.fiyat) + ' ' + kisa(p.ch) + ' (' + fmt(p.fark) + (sell ? ' daha ucuz)' : ' daha yüksek)')
            : sell ? ' ✓ en ucuz' : ' ✓ en yüksek alıcı');
      });
    }
    if (kendi) {
      const bugun = PZ.satis.filter(x => !x.kim && bugunMu(x.t));
      const sat = bugun.filter(x => x.mt === 0), alin = bugun.filter(x => x.mt === 1);
      const top = l => fmt(l.reduce((a, x) => a + x.price, 0));
      if (sat.length || alin.length) o += '\n';
      if (sat.length) o += '\nBugün satılan: ' + sat.length + ' item · ' + top(sat);
      if (alin.length) o += '\nBugün alınan: ' + alin.length + ' item · ' + top(alin);
    }
    return o;
  }

  // Kendi karakterin (Pazarım'da kayıtlı): Pazarım kontrolü yapılır, satış takibi ve 💰 bildirimi de güncellenir.
  // hazir: kısmi aramadan gelen eksiksiz sonuç varsa { mt, items } — siteye tekrar sorulmaz
  async function tgkKendi(hazir) {
    if (hazir) pzSonuc(PZ.ad, hazir.mt, hazir.items);
    else if (!PZ.son || Date.now() - PZ.son.t > TGK_TAZE_MS) {
      for (let i = 0; pzCalisiyor && i < 60; i++) await sleep(1000);      // panelden başlamış kontrol varsa onu bekle
      if (!PZ.son || Date.now() - PZ.son.t > TGK_TAZE_MS) await pzKontrol(false, PZ.ad);
    }
    if (!PZ.son || Date.now() - PZ.son.t > TGK_TAZE_MS * 2)
      return '⚠️ ' + PZ.ad + ' pazarı kontrol edilemedi: ' + ($('uskPzDurum').textContent || 'bilinmeyen hata');
    return tgkPazarMesaj(PZ.ad, PZ.son, true);
  }

  // Kısmi kullanıcı araması: sitede ad içinde "terim" geçen herkesin Sell ve Buy ilanları (2 sorgu).
  // Sonuç: { t, kul: { Ad: { 0: [...sell], 1: [...buy] } }, eksik: { 0: bool, 1: bool } } — 1 dk önbellekte
  const TGK_ARAMA = {};
  async function tgkAra(terim) {
    const k = adNorm(terim), c = TGK_ARAMA[k];
    if (c && Date.now() - c.t < TGK_TAZE_MS) return c;
    const is = tipKuyruk.then(async () => {
      const r = { t: 0, kul: {}, eksik: {} };
      for (const mt of [0, 1]) {
        const bekle = 2500 - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
        const html = await liste({ searchValue: terim, searchType: 1, merchantType: mt, orderType: 0, serverType: FAMILY_TYPE, limitType: 192 });
        const sat = pzSatirlar(html);
        r.eksik[mt] = sat.ham >= 190;                       // site limiti doldu: bazı ilanlar listede olmayabilir
        sat.forEach(it => {
          if (!adNorm(it.user).includes(k)) return;
          const u = r.kul[it.user] = r.kul[it.user] || { 0: [], 1: [] };
          u[mt].push(it);
        });
      }
      r.t = Date.now();
      tgkSonKaydet(r);
      return r;
    });
    tipKuyruk = is.catch(() => {});
    const r = await is;
    for (const x in TGK_ARAMA) if (Date.now() - TGK_ARAMA[x].t > TGK_TAZE_MS) delete TGK_ARAMA[x];
    TGK_ARAMA[k] = r;
    return r;
  }
  // Son görülme (sadece bellekte, 2 saat): aramada pazarı görülen kullanıcılar. Sonra bulunamazsa "en son şu saatte açıktı" denir.
  const TGK_SON = {};   // adNorm(ad) -> { ad, t, mt, n, ch }
  function tgkSonKaydet(r) {
    for (const ad in r.kul) {
      const u = r.kul[ad], mt = u[0].length ? 0 : 1, l = u[mt];
      TGK_SON[adNorm(ad)] = { ad, t: r.t, mt, n: l.length, ch: [...new Set(l.map(i => i.ch))] };
    }
    for (const k in TGK_SON) if (Date.now() - TGK_SON[k].t > 2 * 3600000) delete TGK_SON[k];
  }
  function tgkSonGorulme(terim) {
    const k = adNorm(terim);
    return Object.values(TGK_SON).filter(x => adNorm(x.ad).includes(k)).sort((a, b) => b.t - a.t).slice(0, 3).map(x =>
      x.ad + ' — en son görülme ' + saatKisa(x.t) + ': ' + x.ch.map(uzun).join(', ') + ' ' + (x.mt ? 'Buy' : 'Sell') + ' pazarı, ' + x.n + ' item.').join('\n');
  }
  // Aramadan bir kullanıcının pazarı: Sell'de ilanı varsa Sell, yoksa Buy. Liste eksik olabilecekse null (tam sorgu gerekir)
  function tgkAramadan(r, ad) {
    const u = r.kul[ad]; if (!u) return null;
    if (u[0].length) return r.eksik[0] ? null : { t: r.t, mt: 0, items: u[0] };
    if (r.eksik[0]) return null;
    if (u[1].length) return r.eksik[1] ? null : { t: r.t, mt: 1, items: u[1] };
    return null;
  }
  // Önbellekli arama: yakın zamanda yapılmış bir aramada bu ad birebir varsa siteye sorma (listeden seçilen ad)
  async function tgkAraOnbellek(terim) {
    for (const x in TGK_ARAMA) {
      const c = TGK_ARAMA[x];
      if (Date.now() - c.t < TGK_TAZE_MS && Object.keys(c.kul).some(a => adNorm(a) === adNorm(terim))) return c;
    }
    return tgkAra(terim);
  }
  // Eşleşenler: tam ad varsa o, yoksa tek kişi eşleşiyorsa o seçilir
  function tgkEslesen(r, terim) {
    const adlar = Object.keys(r.kul).filter(a => adNorm(a).includes(adNorm(terim)));
    const tam = adlar.find(a => adNorm(a) === adNorm(terim));
    return { adlar, secilen: tam || (adlar.length === 1 ? adlar[0] : null) };
  }
  // Sıra: kendi karakterin, adı yazılanla başlayanlar, içinde geçenler; sonra alfabetik
  function tgkSirala(adlar, terim) {
    const kt = adNorm(terim), kendi = adNorm(PZ.ad);
    const p = x => (adNorm(x) === kendi ? 0 : adNorm(x).startsWith(kt) ? 1 : 2);
    return adlar.slice().sort((a, b) => p(a) - p(b) || a.localeCompare(b, 'tr'));
  }
  const tgkKomutAdi = ad => (/^[A-Za-z0-9_]{1,32}$/.test(ad) ? '/' + ad : ad);   // Telegram'da dokunulabilir
  function tgkListe(r, adlar, terim) {
    const sirali = tgkSirala(adlar, terim);
    return sirali.slice(0, 15).map(a => {
      const u = r.kul[a];
      return tgkKomutAdi(a) + ' — ' + (u[0].length ? 'Sell ' + u[0].length + ' item' : 'Buy ' + u[1].length + ' item');
    }).join('\n') + (sirali.length > 15 ? '\n… ve ' + (sirali.length - 15) + ' kişi daha (daha uzun yaz)' : '');
  }

  async function tgkPazar(terim) {
    const kendiMi = ad => !!PZ.ad && adNorm(ad) === adNorm(PZ.ad);
    if (kendiMi(terim)) return tgkKendi();                               // tam kendi adın: Pazarım kontrolü
    // Yakın zamanda yapılmış bir aramada bu ad birebir varsa siteye sorma (listeden dokunulan ad)
    if (adNorm(terim).length < 3) return 'En az 3 harf yaz.';
    let r;
    try { r = await tgkAraOnbellek(terim); } catch (e) { return '⚠️ Arama yapılamadı: ' + e.message; }
    const { adlar, secilen } = tgkEslesen(r, terim);
    if (!secilen) {
      if (!adlar.length) {
        if (kendiMi(terim)) return tgkKendi();
        const sg = tgkSonGorulme(terim);
        return '🔎 "' + terim + '" geçen, pazarı açık kullanıcı bulunamadı.\nSite pazarı oyundan 0–4 dk gecikmeyle alır.' +
          (sg ? '\n\n🕒 ' + sg + '\nPazarını kapatmış ya da yeniden kuruyor olabilir (item eklerken/fiyat değiştirirken pazar kısa süre kapanır). Birkaç dakika sonra tekrar dene.' : '');
      }
      return '🔎 "' + terim + '" ile eşleşen ' + adlar.length + ' kullanıcı, hangisi?\n' + tgkListe(r, adlar, terim);
    }
    const hazir = tgkAramadan(r, secilen);
    let o;
    if (kendiMi(secilen)) o = await tgkKendi(hazir);
    else if (hazir) o = tgkPazarMesaj(secilen, hazir, false);
    else {
      try { const x = await pzCekHepsi(secilen); o = tgkPazarMesaj(secilen, { t: Date.now(), mt: x.mt, items: x.items }, false); }
      catch (e) { return '⚠️ ' + secilen + ' pazarı kontrol edilemedi: ' + e.message; }
    }
    const diger = adlar.filter(a => a !== secilen);
    if (diger.length) o += '\n\n🔎 "' + terim + '" geçen diğer kullanıcılar:\n' + tgkListe(r, diger, terim);
    return o;
  }

  // --- Telegram'dan alarm (4.18, 4.20) ---
  // /alarmbuy iron bow +7 100m      → Buy pazarında 100m ve üstü alıcı çıkınca (elindekini satmak için). %5 → 95m ve üstü
  // /alarmsell iron bow +7 100m     → Sell pazarında 100m ve altı satıcı çıkınca (almak için). %5 → 105m ve altı
  // /alarm → liste · /alarmsil 2 (numara, ad ya da kod)
  const takipCalisiyor = () => running || !!(ls.get(K_DURUM, {}) || {}).running;
  const ALARM_ORNEK = 'Buy (elindeki itemi satmak için):\n/alarmbuy iron bow +7 100m → Buy pazarında 100m ve üstüne alan çıkınca\n/alarmbuy iron bow +7 100m %5 → 95m ve üstü\n\n' +
    'Sell (aradığın itemi almak için):\n/alarmsell iron bow +7 100m → Sell pazarında 100m ve altına satan çıkınca\n/alarmsell iron bow +7 100m %5 → 105m ve altı\n\nAdın bir kısmını yazman yeter.';
  function tgkAlarmListe() {
    if (!ALARM.length) return '🔔 Alarm yok.\n\n' + ALARM_ORNEK;
    return '🔔 Alarmlar (' + ALARM.length + ')\n' + ALARM.map((a, i) => {
      const al = alSt(a);
      const b = al && al.anahtar ? al.es[0] : null;
      return (i + 1) + '. ' + YON_IKON[a.yon] + ' ' + YON_AD[a.yon] + ' — ' + a.ad + ': ' + alarmAralik(a) + '\n   ' +
        (b ? 'ŞU AN VAR: ' + fmt(b.price) + ' ' + kisa(b.ch) + ' — ' + b.user + ' @ ' + b.loc : alarmDurumMetin(a, al));
    }).join('\n') + '\n\nSilmek: /alarmsil 1' + (takipCalisiyor() ? '' : '\n⚠️ Takip şu an durmuş: alarmların çalışması için panelde Başlat\'a bas.');
  }
  async function tgkAlarm(yon, arg) {
    const kmt = '/alarm' + yon;
    if (!arg.length) return 'Kullanım:\n\n' + ALARM_ORNEK;
    let oran = 0, arti = '';
    const kalan = [];
    for (const t of arg) {
      let m;
      if ((m = t.match(/^%(\d+(?:[.,]\d+)?)$/) || t.match(/^(\d+(?:[.,]\d+)?)%$/))) { oran = Math.min(100, +m[1].replace(',', '.')); continue; }
      if ((m = t.match(/^\(?\+(\d{1,2})\)?$/))) { arti = m[1]; continue; }
      kalan.push(t);
    }
    const fiyat = kalan.length > 1 ? fiyatOku(kalan[kalan.length - 1]) : null;
    if (!fiyat) return '⚠️ Fiyatı item adından sonra yaz.\nÖrnek: ' + kmt + ' iron bow +7 100m %5  (100m = 100.000.000; 100.000.000, 5,5m, 500k da olur)';
    const ad = kalan.slice(0, -1).join(' ');
    const ek = ' ' + kalan[kalan.length - 1] + (oran ? ' %' + oran : '');
    let r;
    try { r = await alarmItemBul(ad, arti); } catch (e) { return '⚠️ Item aranamadı: ' + e.message; }
    if (!r.length) return '🔎 "' + ad + (arti ? ' +' + arti : '') + '" bulunamadı, benzer bir item de çıkmadı.\nArtıyı ayrı yaz (ör. ' + kmt + ' iron bow +7 100m). Item şu an pazarda hiç yoksa adla bulunamaz, kodla kur: ' + kmt + ' 168410007 100m';
    if (r.length > 1 && !yakinTek(r)) return (r.yakin ? '🔎 "' + ad + (arti ? ' +' + arti : '') + '" bulunamadı. Bunlardan biri mi? Kodla yaz:\n' : '🔎 Birden fazla item var, kodla yaz:\n') +
      r.map(([i, n]) => n + ' — ' + kmt + ' ' + i + ek).join('\n');
    const [id, nm] = r[0];
    const duzeltme = r.yakin ? '✏️ "' + ad + '" bulunamadı, en yakın item: ' + nm + '. Yanlışsa /alarmsil ile sil.\n' : '';
    const vardi = !!alarmBul(id, yon);
    const a = alarmKur(id, nm, yon, fiyat, oran, true);
    const al = alSt(a);
    return duzeltme + '✅ ' + YON_AD[yon] + ' alarmı ' + (vardi ? 'güncellendi' : 'kuruldu') + ': ' + nm + '\n' +
      (yon === 'sell' ? 'Biri ' + AYAR.kanallar.map(kisa).join(' ') + ' kanallarında Sell pazarına ' + fmt(alarmSinir(a)) + ' ve altına koyarsa haber veririm (gidip alabilirsin).'
        : 'Biri ' + AYAR.kanallar.map(kisa).join(' ') + ' kanallarında Buy pazarına ' + fmt(alarmSinir(a)) + ' ve üstüne alış kurarsa haber veririm (gidip satabilirsin).') + '\n' +
      (al ? (al.anahtar ? YON_IKON[yon] + ' Şu an eşleşen var (ayrı mesaj gönderildi).' : 'Şu an eşleşen yok. ' + alarmDurumMetin(a, al))
        : takipCalisiyor() ? 'İlk kontrol birkaç saniye içinde.' : '⚠️ Takip şu an durmuş: çalışması için panelde Başlat\'a bas.') +
      '\n\nListe: /alarm · Silmek: /alarmsil';
  }
  function tgkAlarmSil(arg) {
    if (!arg.length) return ALARM.length ? 'Hangisi? /alarmsil 1 şeklinde numara yaz:\n\n' + tgkAlarmListe() : '🔔 Alarm yok.';
    const t = arg.join(' ');
    let es = [];
    if (/^\d{1,3}$/.test(t)) es = ALARM[+t - 1] ? [ALARM[+t - 1]] : [];
    else if (/^\d{6,}$/.test(t)) es = ALARM.filter(a => a.id === t);
    else {
      const ic = t.match(/^(.*?)\s*\(?\+(\d{1,2})\)?\s*$/);
      es = ALARM.filter(x => adUyar(x.ad, ic ? ic[1] : t, ic ? ic[2] : ''));
    }
    if (es.length > 1) return 'Birden fazla alarm eşleşti, numarayla yaz:\n\n' + tgkAlarmListe();
    const a = es[0];
    if (!a) return '⚠️ Böyle bir alarm yok.\n\n' + tgkAlarmListe();
    alarmSil(a.id, a.yon);
    return '🗑 ' + YON_AD[a.yon] + ' alarmı silindi: ' + a.ad + ' (' + alarmAralik(a) + ')' + (ALARM.length ? '\n\n' + tgkAlarmListe() : '');
  }

  function tgkSaat() {
    sonVeriAl(sonVeriAyikla(document), sayfaTaze());
    const ks = Object.keys(KANALLAR);
    if (!ks.some(k => SONVERI[k])) return '🕒 Sitenin son veri saatleri okunamadı (sayfada bulunamadı).';
    const eski = ks.filter(svEski);
    return '🕒 Site son veri (Atlas)\n' + ks.map(svTgSatir).join('\n') +
      '\n\n' + (!svGuncel() ? '❔ Sitenin güncel saatleri son ' + (SV_GUVEN_MS / 60000) + ' dk\'da okunamadı; yukarıdaki saatler eski bir okumadan.'
        : eski.length ? '⚠️ ' + eski.map(uzun).join(', ') + ' güncel değil: ' + (eski.length > 1 ? 'bu kanallardaki' : 'bu kanaldaki') + ' fiyatlar ve pazarlar eski. Buradaki fırsatlar Telegram\'a gönderilmiyor, veri güncellenince fırsat hâlâ açıksa gönderilir.'
        : '✅ Tüm kanallar güncel (site normalde 0–4 dk\'da bir günceller).') +
      (SONVERI._ok ? '\nProgramın son okuması: ' + saat(SONVERI._ok) : '');
  }
  const tgkYardim = () => '🤖 Pazar sorgusu\n' +
    'Kullanıcı adını ya da bir parçasını yaz (ör. caraxes ya da /caraxes, en az 3 harf).\n' +
    'Tek kişi eşleşirse pazarını gönderirim; birden fazlaysa liste gelir, ada dokunman yeterli.\n' +
    '/p ya da /bot: Pazarım\'da kayıtlı karakterin' + (PZ.ad ? ' (' + PZ.ad + ')' : '') + '.\n' +
    '/saat: sitenin her Atlas kanalını en son ne zaman güncellediği.\n' +
    '/alarmbuy iron bow +7 100m: Buy pazarında 100m ve üstüne alan çıkınca (satmak için); %5 eklersen 95m ve üstü.\n' +
    '/alarmsell iron bow +7 100m: Sell pazarında 100m ve altına satan çıkınca (almak için); %5 eklersen 105m ve altı.\n' +
    'Adın bir kısmı yeter. /alarm: liste, /alarmsil 1: sil.\n' +
    'Grupta: /bot Ad (ör. /bot caraxes). Grupta başka botlar olduğu için sadece /bot, /alarmbuy, /alarmsell, /alarm, /alarmsil, /saat ile yazılanlara cevap veririm.\n\n' +
    'Not: Sadece bilgisayarda uskopazar sekmesi açıkken cevap verebilirim. Aynı arama 1 dk içinde tekrar yapılırsa siteye sormam.';
  const TGK_KOMUTLAR = [
    { command: 'bot', description: 'Kullanıcının pazarı: /bot Ad (boş: kendi pazarım)' },
    { command: 'p', description: 'Kendi pazarım' },
    { command: 'pazar', description: 'Kullanıcının pazarı: /pazar Ad (boş: kendi pazarım)' },
    { command: 'alarmbuy', description: 'Satmak için: /alarmbuy item +7 100m [%5] → 100m ve üstü buy' },
    { command: 'alarmsell', description: 'Almak için: /alarmsell item +7 100m [%5] → 100m ve altı sell' },
    { command: 'alarm', description: 'Alarm listesi' },
    { command: 'alarmsil', description: 'Alarm sil: /alarmsil 1' },
    { command: 'saat', description: 'Sitenin kanal başına son veri saati' },
    { command: 'yardim', description: 'Nasıl kullanılır' }];

  // Telegram mesajı en fazla 4096 karakter: uzunsa satır sınırından bölünür
  async function tgkGonder(chat, text) {
    const parca = []; let cur = '';
    text.split('\n').forEach(l => {
      if (cur && (cur + '\n' + l).length > 3900) { parca.push(cur); cur = l; } else cur = cur ? cur + '\n' + l : l;
    });
    if (cur) parca.push(cur);
    for (const p of parca) await tgApi('sendMessage', { chat_id: chat, text: p, disable_web_page_preview: 'true' });
  }

  async function tgkIsle(m) {
    const metin = String(m.text || '').trim();
    if (!metin) return null;
    const ozel = m.chat.type === 'private';
    const parca = metin.split(/\s+/);
    let ad = null, cevap = null, kendi = false;
    if (metin[0] === '/') {
      // Grupta başka botlar da olabilir (4.10): "/komut@BaskaBot" yok sayılır; grupta sadece /bot, /pazar, /p, /yardim,
      // bize adresli "/ad@BizimBot" ve az önce listede gösterilen adlar (dokunulan /Ad) cevaplanır.
      const at = (parca[0].match(/@(\S+)$/) || [])[1];
      const bize = !!at && !!tgBenimAd && at.toLowerCase() === tgBenimAd.toLowerCase();
      if (at && tgBenimAd && !bize) return null;                      // başka bota yazılmış komut
      const kmt = parca[0].slice(1).replace(/@.*$/, '');
      const kk = kmt.toLocaleLowerCase('tr-TR');
      const listede = () => Object.values(TGK_ARAMA).some(c => Date.now() - c.t < TGK_TAZE_MS && Object.keys(c.kul).some(a => adNorm(a) === adNorm(kmt)));
      if (['bot', 'pazar', 'pazarim', 'pazarım', 'p'].includes(kk)) {
        if (parca[1]) ad = parca[1];
        else if (PZ.ad) kendi = true;
        else cevap = 'Pazarım\'da kayıtlı karakter yok. /bot Ad şeklinde yaz.';
      } else if (['alarm', 'alarmlar'].includes(kk)) cevap = parca[1] ? '⚠️ Alarm artık ikiye ayrıldı:\n\n' + ALARM_ORNEK : tgkAlarmListe();
      else if (['alarmbuy', 'alarmsell'].includes(kk)) cevap = await tgkAlarm(kk.slice(5), parca.slice(1));
      else if (['alarmsil', 'alarmkaldir', 'alarmkaldır'].includes(kk)) cevap = tgkAlarmSil(parca.slice(1));
      else if (kk === 'saat') cevap = tgkSaat();
      else if (['yardim', 'yardım'].includes(kk) || (['start', 'help'].includes(kk) && (ozel || bize))) cevap = tgkYardim();
      else if (!ozel && !bize && !listede()) return null;            // grupta başka botun komutu olabilir
      else if (kmt) ad = kmt;                                         // /caraxes → "caraxes" araması
      else cevap = tgkYardim();
    } else {
      if (!ozel) return null;                                        // grupta düz mesajlar sorgu sayılmaz
      if (parca.length === 1) ad = parca[0];
      else cevap = 'Sadece kullanıcı adını ya da bir parçasını yaz (ör. caraxes).';
    }
    if (ad && !TGK_AD.test(ad)) { cevap = 'Geçersiz kullanıcı adı: ' + ad; ad = null; }
    if (kendi) cevap = await tgkKendi();
    else if (ad) cevap = await tgkPazar(ad);
    await tgkGonder(m.chat.id, cevap);
    return kendi ? PZ.ad : ad || metin.slice(0, 20);
  }

  async function tgkDongu() {
    let hata = 0, komutToken = '';
    while (true) {
      if (TG.komut === false || !TG.token || !TG.chat) {
        tgkDurumYaz(TG.komut === false ? 'Kapalı.' : 'Token ve Chat ID girilince dinlemeye başlar.');
        await sleep(10000); continue;
      }
      if (komutToken !== TG.token) {                           // Telegram'da komut menüsünü bir kez kur
        try { await tgApi('setMyCommands', { commands: JSON.stringify(TGK_KOMUTLAR) }); } catch (e) {}
        try { const me = await tgApi('getMe', {}); tgBenimAd = me.username || ''; } catch (e) {}
        komutToken = TG.token;
      }
      const ac = tgPollAbort = new AbortController();
      const zaman = setTimeout(() => ac.abort(), (TGK_BEKLE_SN + 20) * 1000);
      try {
        const up = await tgApi('getUpdates', { offset: ls.get(K_TG_OFS, 0), timeout: TGK_BEKLE_SN, allowed_updates: JSON.stringify(['message']) }, ac.signal);
        clearTimeout(zaman);
        hata = 0;
        if (!/^(Dinleniyor|Cevap)/.test($('uskTgKomutDurum').textContent)) tgkDurumYaz('Dinleniyor: botuna kullanıcı adı yaz.');
        for (const u of up) {
          ls.set(K_TG_OFS, u.update_id + 1);                    // işlenen mesaj bir daha gelmesin (sayfa yenilense de)
          const m = u.message; if (!m || !m.chat) continue;
          tgSonGelen = m;
          if (m.from && m.from.is_bot) continue;                 // diğer botların mesajları
          if (String(m.chat.id) !== String(TG.chat)) {             // sadece kayıtlı sohbete cevap verilir
            if (m.chat.type === 'private' && Date.now() / 1000 - m.date <= TGK_ESKI_SN) {
              // 4.19: bota özelden yazan kişi (ör. satış bildirimi alacak arkadaş) — Pazarım'daki "Bul" düğmesi için kaydedilir
              tgOzelKaydet(m);
              if (/^\/start\b/i.test(m.text || '')) tgkGonder(m.chat.id, '👋 Merhaba! Chat ID\'n: ' + m.chat.id +
                '\nSeni ekleyen kişinin programı, pazarında bir şey satılınca buraya yazacak.').catch(() => {});
            }
            continue;
          }
          if (Date.now() / 1000 - m.date > TGK_ESKI_SN) continue; // sekme kapalıyken yazılmış eski mesaj
          try {
            const k = await tgkIsle(m);
            if (k) tgkDurumYaz('Dinleniyor. Son sorgu: ' + k + ' (' + saat(Date.now()) + ')');
          } catch (e) { tgkDurumYaz('Cevap gönderilemedi: ' + e.message); }
        }
      } catch (e) {
        clearTimeout(zaman);
        if (e.name === 'AbortError') { await sleep(1000); continue; }   // ayar değişti / Chat ID bul / zaman aşımı
        hata++;
        tgkDurumYaz(/conflict|terminated/i.test(e.message)
          ? 'Bu bot başka bir yerde de dinleniyor (başka bilgisayar/program). Tekrar denenecek.'
          : 'Telegram bağlantı hatası: ' + e.message + ' (tekrar denenecek)');
        await sleep(Math.min(300000, 15000 * hata));
      } finally { if (tgPollAbort === ac) tgPollAbort = null; }
    }
  }

  function tgKomutKur() {
    if (tgkVar) return; tgkVar = true;
    if (!navigator.locks) { tgkDongu(); return; }
    tgkDurumYaz('Başka bir uskopazar sekmesi dinliyor (o kapanınca bu sekme devralır).');
    navigator.locks.request('uskTgKomutKilit', () => { tgkDurumYaz('Bağlanıyor...'); return tgkDongu(); });
  }
  ['uskTgKomut', 'uskTgToken', 'uskTgChat'].forEach(i => $(i).addEventListener('change', () => { if (tgPollAbort) tgPollAbort.abort(); }));

  // ---------------- Item ekleme ----------------
  const norm = s => String(s).toLowerCase().replace(/\s+/g, '');
  // Sitede ad + artı seviyesiyle item ara (Sell + Buy, 2 sorgu). Dönüş: [[kod, ad], ...]; birden fazla tür varsa adın sonuna [kodun son 3 hanesi]
  // kismi=true (4.18, alarm): ad tam değilse adında yazılan harfler geçen itemler de döner (tam eşleşme varsa sadece o)
  async function itemBul(ad, arti, kismi) {
    if (/^\d{6,}$/.test(ad)) { const m = await marj(ad); return [[ad, m.name || ad]]; }   // Doğrudan item kodu
    const hedef = norm(arti !== '' ? ad + '(+' + arti + ')' : ad);
    const ids = new Map(), yakin = new Map();
    const kontrolEt = (iid, nm) => { if (!iid) return; itemAdKaydet(iid, nm); if (norm(nm) === hedef) ids.set(iid, nm); else if (kismi && adUyar(nm, ad, arti)) yakin.set(iid, nm); };
    for (const mt of [0, 1]) {
      const bekle = 2500 - (Date.now() - sonSorgu); if (bekle > 0) await sleep(bekle);
      const html = await liste(Object.assign({ searchValue: ad, merchantType: mt, serverType: FAMILY_TYPE, Item_Arti: arti || 0 }, kismi ? { limitType: 192 } : {}));
      if (html.trim()[0] === '{') {                       // Site "hangi item?" seçim listesi döndürdüyse
        try {
          const j = JSON.parse(html);
          (j.items || []).forEach(it => {
            const iid = String(it.id || it.item_id || it.num || ''), nm = String(it.name || it.label || '').trim();
            kontrolEt(iid, nm);
          });
        } catch (e) {}
      } else {
        new DOMParser().parseFromString(html, 'text/html').querySelectorAll('[data-usk-filter-kind="item"]').forEach(b => {
          kontrolEt(b.getAttribute('data-filter-id'), b.textContent.trim());
        });
      }
    }
    itemAdSakla();
    const bulunan = ids.size ? ids : yakin;
    const sayi = {};                                      // aynı adlı farklı kodlar: adın sonuna [son 3 hane]
    bulunan.forEach(nm => { sayi[nm] = (sayi[nm] || 0) + 1; });
    return [...bulunan].map(([iid, nm]) => [iid, sayi[nm] > 1 ? nm + ' [' + iid.slice(-3) + ']' : nm]);
  }
  // Kısmi ad eşleşmesi: yazılan her kelime item adında geçmeli ("iron b" → Iron Bow); artı yazıldıysa "(+7)" birebir olmalı
  function adUyar(nm, ad, arti) {
    const n = norm(String(nm).replace(/\s*\[\d+\]$/, ''));
    if (arti !== '' && !n.includes('(+' + arti + ')')) return false;
    const kel = String(ad).toLowerCase().split(/\s+/).filter(Boolean);
    return kel.length > 0 && kel.every(k => n.includes(k));
  }
  async function ekle() {
    const ad = $('uskAd').value.trim(); const arti = $('uskArti').value.trim();
    if (!ad) return;
    const sonuc = $('uskEkleSonuc'); sonuc.textContent = 'Aranıyor...';
    try {
      const bulunan = await itemBul(ad, arti);
      const yeniler = bulunan.filter(([iid]) => !WATCH.some(([w]) => w === iid));
      if (!bulunan.length) { sonuc.textContent = 'Bulunamadı. Adı sitedeki gibi yaz (ör. "Iron Bow") ve + seviyesini ayrı kutuya gir. Item şu an pazarda ilanda değilse bulunamaz.'; return; }
      WATCH.push(...yeniler); kaydetListe(); render();
      sonuc.textContent = yeniler.length ? 'Eklendi: ' + yeniler.map(x => x[1]).join(', ') : 'Zaten listede.';
      $('uskAd').value = ''; $('uskArti').value = '';
    } catch (e) { sonuc.textContent = 'Hata: ' + e.message; }
  }
  // Alarm için item bul (4.18): önce takip listesi ve mevcut alarmlarda (sorgu yok), yoksa sitede ara.
  // "Iron Bow (+7)" gibi artı adın içinde de yazılabilir. Dönüş: [[kod, ad], ...]
  async function alarmItemBul(ad, arti) {
    ad = String(ad).trim(); arti = String(arti == null ? '' : arti).trim();
    const ic = ad.match(/^(.*?)\s*\(\+(\d{1,2})\)\s*(\[\d+\])?$/);
    if (ic) { ad = ic[1]; if (!arti) arti = ic[2]; }
    const bilinen = new Map(WATCH.map(([i, n]) => [i, n]));
    ALARM.forEach(a => { if (!bilinen.has(a.id)) bilinen.set(a.id, a.ad); });
    if (/^\d{6,}$/.test(ad)) return bilinen.has(ad) ? [[ad, bilinen.get(ad)]] : itemBul(ad, '');
    const hedef = norm(arti !== '' ? ad + '(+' + arti + ')' : ad);
    const yerel = [...bilinen].filter(([, n]) => norm(n).replace(/\[\d+\]$/, '') === hedef);
    if (yerel.length) return yerel;
    // Kısmi ad (4.18): "iron bow +7", "mirage +8", "iron b +7" — önce takip listesi/alarmlar (sorgu yok), yoksa sitede ara
    const kismiYerel = [...bilinen].filter(([, n]) => adUyar(n, ad, arti));
    if (kismiYerel.length) return kismiYerel;
    const r = await itemBul(ad, arti, true);
    if (r.length) return r.slice(0, 12);
    // 4.22 Yazım hatası ("iron impack" → Iron Impact): önce daha önce görülmüş item adları arasında en yakınlar (sorgu yok),
    // yoksa sitede kelimenin bir kısmıyla ara (en fazla 3 arama × 2 sorgu) ve gelen adları benzerliğe göre sırala.
    const havuz = () => { const h = new Map(Object.entries(ITEMAD)); bilinen.forEach((n, i) => h.set(i, n)); return h; };
    let y = yakinBul(ad, arti, havuz());
    // Havuz eksik olabilir (daha iyi eşleşen item hiç görülmemiş olabilir): çok yakın (≥ %90) bir aday yoksa sitede de ara
    if (!(y.length && y[0][2] >= 0.9)) {
      for (const t of yakinTerimler(ad)) {
        await itemBul(t, arti, true);                       // bulduğu tüm adları ITEMAD'a yazar
        y = yakinBul(ad, arti, havuz());
        if (y.length && y[0][2] >= 0.9) break;
      }
    }
    y.yakin = true;
    return y;
  }
  // --- Yakın ad (4.22) ---
  // Görülen item adları (id → ad): sitede yapılan aramalardan toplanır, yazım hatası olunca sorgusuz aday havuzu olur
  const K_ITEMAD = 'uskTakipItemAd';
  let ITEMAD = ls.get(K_ITEMAD, {});
  let itemAdYeni = false;
  function itemAdKaydet(id, nm) { if (id && nm && ITEMAD[id] !== nm) { ITEMAD[id] = nm; itemAdYeni = true; } }
  function itemAdSakla() {
    if (!itemAdYeni) return; itemAdYeni = false;
    const k = Object.keys(ITEMAD); if (k.length > 3000) k.slice(0, k.length - 3000).forEach(i => delete ITEMAD[i]);
    ls.set(K_ITEMAD, ITEMAD);
  }
  WATCH.forEach(([i, n]) => itemAdKaydet(i, String(n).replace(/\s*\[\d+\]$/, '')));
  // Harf düzeltme mesafesi (yer değiştirme dahil)
  function mesafe(a, b) {
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  // 0–1 benzerlik: yazılan ile item adı (artı ve [kod] hariç). İki yol, hangisi yüksekse:
  //  - bütün yazı: harf düzeltme mesafesi (kısa yazıldıysa adın baş kısmıyla da)
  //  - kelime kelime (4.23): yazılan her kelime, addaki bir kelimenin başıyla kıyaslanır (kısaltma: "hepa exp iron bow" →
  //    Hepa's Exceptional Iron Bow); kelime puanlarının ortalaması, adda karşılığı olmayan her kelime için az bir eksi
  const kelimeler = x => String(x).toLowerCase().replace(/\s*\[\d+\]$/, '').replace(/\(\+\d+\)/g, ' ').replace(/['’`.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  function benzerlik(yazilan, nm) {
    const t = norm(yazilan).replace(/\(\+\d+\)/g, ''), n = norm(String(nm).replace(/\s*\[\d+\]$/, '')).replace(/\(\+\d+\)/g, '');
    if (t.length < 4 || !n) return 0;
    const r = (a, b) => 1 - mesafe(a, b) / Math.max(a.length, b.length);
    const butun = Math.max(r(t, n), t.length < n.length ? r(t, n.slice(0, t.length)) : 0);
    const tk = kelimeler(yazilan), nk = kelimeler(nm);
    if (!tk.length || !nk.length) return butun;
    const kullanilan = new Set();
    let top = 0;
    for (const w of tk) {
      let en = 0, enI = -1;
      nk.forEach((v, i) => {
        const bas = v.slice(0, w.length);                                   // kelimenin başı (kısaltma)
        const p = Math.max(1 - mesafe(w, bas) / w.length, r(w, v)) - (kullanilan.has(i) ? 0.3 : 0);
        if (p > en) { en = p; enI = i; }
      });
      if (enI >= 0) kullanilan.add(enI);
      top += Math.max(0, en);
    }
    const kelime = top / tk.length - 0.02 * Math.max(0, nk.length - kullanilan.size);
    return Math.max(butun, kelime);
  }
  // Havuzdan en yakın adlar: [[id, ad, skor], ...] (skor ≥ 0,7, en fazla 6; aynı ada sahip farklı kodlar ayrı)
  function yakinBul(ad, arti, havuz) {
    const out = [];
    havuz.forEach((nm, id) => {
      if (arti !== '' && !norm(nm).includes('(+' + arti + ')')) return;
      const sk = benzerlik(ad, nm);
      if (sk >= 0.7) out.push([id, nm, sk]);
    });
    out.sort((a, b) => b[2] - a[2]);
    const sayi = {}; out.forEach(x => { sayi[x[1]] = (sayi[x[1]] || 0) + 1; });
    return out.slice(0, 6).map(([i, n, sk]) => [i, sayi[n] > 1 && !/\[\d+\]$/.test(n) ? n + ' [' + i.slice(-3) + ']' : n, sk]);
  }
  // Sitede denenecek kısa aramalar (en fazla 3): uzun kelimeden kısaya her kelime (5+ harfliyse son harfi atılmış hali,
  // sonda yazım hatası olabilir), kelime azsa en uzun kelimenin ilk yarısı
  function yakinTerimler(ad) {
    const kel = String(ad).toLowerCase().split(/\s+/).filter(k => k.length >= 3).sort((a, b) => b.length - a.length);
    if (!kel.length) return [];
    const t = kel.map(w => (w.length >= 5 ? w.slice(0, -1) : w));
    t.push(kel[0].slice(0, Math.max(3, Math.ceil(kel[0].length / 2))));
    return [...new Set(t)].filter(x => x !== String(ad).toLowerCase()).slice(0, 3);
  }
  // Yakın ad sonucunda tek ve açık bir aday varsa onu seç (yoksa kullanıcıya liste gösterilir)
  const yakinTek = r => !!r.yakin && r.length > 0 && r[0][2] >= 0.8 && (r.length === 1 || r[0][2] - r[1][2] >= 0.08);

  // ---------------- Döngü ----------------
  async function dongu(token) {
    while (running && token === timerToken) {
      let L = turListe();                                   // takip listesi + listede olmayan alarm itemleri (4.18)
      if (!L.length) { $('uskDurum').textContent = 'Liste boş.'; await sleep(5000); continue; }
      if (idx >= L.length) idx = 0;
      // Yeni kurulan alarm: sırasını beklemeden önce o kontrol edilir (tur sırası kaymaz)
      let onc = null;
      while (oncelik.length && !onc) { const i = oncelik.shift(); onc = L.find(([x]) => x === i) || null; }
      const [id, ad, sadeceAlarm] = onc || L[idx];
      $('uskDurum').textContent = 'Tur ' + (turSayisi + 1) + ' — kontrol: ' + ad + (onc ? ' (yeni alarm)' : '');
      try { await kontrol(id, ad, !!sadeceAlarm); }
      catch (e) { $('uskDurum').textContent = 'Hata (' + ad + '): ' + e.message; }
      if (!running || token !== timerToken) break;
      render();
      L = turListe();
      if (!onc) { idx++; if (idx >= L.length) { idx = 0; turSayisi++; } }
      if (!L.length) continue;
      ls.set(K_DURUM, { running: true, idx });
      // Belirli süre dolduysa sayfayı yenile (Tampermonkey yeniden yükleyip kaldığı yerden devam ettirir)
      if (TM && Date.now() - basladi > YENILEME_DK * 60000) { $('uskDurum').textContent = 'Sayfa yenileniyor...'; location.reload(); return; }
      const ara = oncelik.length ? 3000 : Math.round(TUR_SURESI_MS / L.length);
      const firsatSay = WATCH.filter(([i]) => state[i] && state[i].tur === 'firsat').length;
      const dusukSay = WATCH.filter(([i]) => state[i] && state[i].tur === 'dusuk').length;
      const serverSay = WATCH.filter(([i]) => state[i] && state[i].tur === 'server').length;
      $('uskDurum').textContent = 'Çalışıyor [' + AYAR.kanallar.map(kisa).join(' ') + (AYAR.capraz && AYAR.kanallar.length > 1 ? ', kanallar arası' : '') +
        '] — tur ' + (turSayisi + 1) + ', sıradaki: ' + L[idx][1] + ' (' + Math.round(ara / 1000) + ' sn sonra) — açık fırsat: ' + firsatSay + ', server farkı: ' + serverSay + ', düşük: ' + dusukSay +
        (ALARM.length ? ', alarm: ' + alarmAcik().length + '/' + ALARM.length : '');
      uyariGuncelle();
      await sleep(ara);
    }
  }

  // --- Tek sekme kilidi: takip aynı anda yalnızca bir uskopazar sekmesinde çalışır ---
  let kilitBirak = null;
  function kilitAl() {
    if (kilitBirak) return Promise.resolve(true);
    if (!navigator.locks) return Promise.resolve(true);
    return new Promise(res => {
      navigator.locks.request('uskTakipKilit', { ifAvailable: true }, lock => {
        if (!lock) { res(false); return; }
        res(true);
        return new Promise(r => { kilitBirak = r; });   // sekme kapanınca/yenilenince kilit kendiliğinden bırakılır
      });
    });
  }
  // Diğer sekmede değişen fiyat, liste, geçmiş ve kanal ayarını bu sekmede de göster
  window.addEventListener('storage', e => {
    if (e.key === K_FIYAT) {
      const yeni = ls.get(K_FIYAT, {});
      for (const k in state) delete state[k];
      Object.assign(state, yeni);
      for (const k in state) if (state[k].t) state[k].t = new Date(state[k].t);
      render();
    } else if (e.key === K_GECMIS) {
      GECMIS = ls.get(K_GECMIS, []); renderGecmis();
    } else if (e.key === K_TG) {
      TG = Object.assign({}, TG_VARSAYILAN, ls.get(K_TG, {})); tgGoster();
    } else if (e.key === K_AYAR) {
      AYAR = Object.assign({}, VARSAYILAN_AYAR, ls.get(K_AYAR, {})); ayarGoster(); render();
    } else if (e.key === K_SONVERI) {
      SONVERI = ls.get(K_SONVERI, {}); render(); pzRender();
    } else if (e.key === K_PAZARIM) {
      PZ = pzYukle(); pzRender();
    } else if (e.key === K_ALARM) {
      // Başka sekmede (ör. Telegram'ı dinleyen sekme) alarm kuruldu/değişti: bu sekme takibi çalıştırıyorsa hemen kontrol et
      const eski = new Map(ALARM.map(a => [a.id + '|' + a.yon, a.fiyat + '|' + a.oran]));
      ALARM = ls.get(K_ALARM, []);
      ALARM.forEach(a => { if (eski.get(a.id + '|' + a.yon) !== a.fiyat + '|' + a.oran) alarmEklendi(a.id, a.yon); });
      render();
    } else if (e.key === K_LISTE) {
      WATCH = ls.get(K_LISTE, WATCH); if (idx >= WATCH.length) idx = 0; render();
    }
  });

  async function start() {
    if (!(await kilitAl())) {
      $('uskDurum').textContent = 'Takip başka bir uskopazar sekmesinde çalışıyor. Bu sekme sadece fiyatları gösteriyor.';
      return;
    }
    running = true; timerToken++;
    $('uskBasla').textContent = 'Durdur'; $('uskBasla').style.background = '#dc2626';
    ls.set(K_DURUM, { running: true, idx }); uyariGuncelle();
    dongu(timerToken);
  }
  function stop() {
    running = false; timerToken++;
    $('uskBasla').textContent = 'Başlat'; $('uskBasla').style.background = '#16a34a';
    $('uskDurum').textContent = 'Durdu.'; ls.set(K_DURUM, { running: false, idx }); uyariGuncelle();
    if (kilitBirak) { kilitBirak(); kilitBirak = null; }
  }

  // ---------------- Yeni sürüm kontrolü (4.14) ----------------
  // Sadece GitHub'a sorar (uskopazar'a sorgu atmaz): açılıştan 15 sn sonra, sonra saatte bir.
  const surumSayi = v => String(v).split('.').map(x => parseInt(x, 10) || 0);
  function surumBuyuk(a, b) {
    const x = surumSayi(a), y = surumSayi(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  }
  async function surumKontrol() {
    try {
      const r = await fetch(GUNCEL_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const m = (await r.text()).match(/@version\s+([\d.]+)/);
      if (!m || !surumBuyuk(m[1], SURUM)) return;
      const b = $('uskYeniSurum');
      b.textContent = '🔄 v' + m[1]; b.style.display = '';
    } catch (e) { /* internet/GitHub erişilemezse sessiz geç */ }
  }
  $('uskYeniSurum').onclick = () => window.open(GUNCEL_URL, '_blank');
  $('uskBaslikEk').title = 'Sürüm ' + SURUM;
  setTimeout(surumKontrol, 15000); setInterval(surumKontrol, 3600000);
  // 4.21: Bu sürümle açılan sekme, sürümünü yazar. Eski sürümle açık kalmış diğer sekmeler (4.21 ve sonrası) bunu görünce
  // kendini yeniler; böylece Telegram dinleyicisini ya da takibi eski kodla tutan bir sekme kalmaz.
  const K_SURUM_TAB = 'uskTakipSurumTab';
  let eskiYenileniyor = false;
  const eskiSekmeKontrol = v => {
    if (!v || !surumBuyuk(v, SURUM) || eskiYenileniyor) return false;
    eskiYenileniyor = true;
    $('uskDurum').textContent = 'Yeni sürüm (' + v + ') başka sekmede açıldı, bu sekme yenileniyor...';
    setTimeout(() => location.reload(), 1500 + Math.random() * 2000);
    return true;
  };
  window.addEventListener('storage', e => { if (e.key === K_SURUM_TAB) eskiSekmeKontrol((ls.get(K_SURUM_TAB, {}) || {}).v); });
  ls.set(K_SURUM_TAB, { v: SURUM, t: Date.now() });   // açılışta sadece yazılır (yenilenince de eski kalıyorsa döngüye girmesin)

  ayarGoster(); tgGoster(); render(); renderGecmis(); pzRender(); renderAlarm(); if (PZ.oto) pzOtoKur();
  tgKomutKur();
  window.__uskTakip = { start, stop, state, show: () => { box.style.display = ''; } };
  // Sayfa yenilendiyse ve önceden çalışıyorduysa kaldığı yerden devam et
  const onceki = ls.get(K_DURUM, null);
  if (TM && onceki && onceki.running) { idx = onceki.idx || 0; start(); }
})();
