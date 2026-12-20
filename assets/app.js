
(function () {
  'use strict';
  var KEY = 'tpms_html_state_v1', PER = 15, YEAR = '2026';
  var S, flashMsgs = [], app = document.getElementById('app');

  // ---------- state
  function load() {
    try { var s = localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) {}
    return JSON.parse(JSON.stringify(window.TPMS_DATA));
  }
 

async function loadSharedData() {
    const response = await fetch(
        'https://tpms-zvee.onrender.com/api/data',
        {
            method: 'GET',
            credentials: 'include'
        }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || 'Could not load shared data.');
    }

    // Load all shared records from MySQL.
    var sections = [
        'users',
        'species',
        'sites',
        'species_sites',
        'batches',
        'plantings',
        'monitoring',
        'activity'
    ];

    sections.forEach(function (section) {
        S[section] = result.data[section] || [];
    });

    console.log('Shared TPMS data loaded from MySQL!');
}



function save() {
    // Temporary local backup only.
    // MySQL saving is handled by separate API routes.
    try {
        localStorage.setItem(KEY, JSON.stringify(S));
    } catch (e) {
        console.error('Local backup failed:', e);
    }
}



  S = load();
  var session = null; try { session = sessionStorage.getItem('tpms_user'); } catch (e) {}

  // ---------- helpers
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return Number(n || 0).toLocaleString('en-US'); }
  function pct(a, b) { return b ? (Math.round(a / b * 1000) / 10) + '%' : '—'; }
  function today() { return new Date().toISOString().slice(0, 10); }
  function by(list, key, id) { for (var i = 0; i < list.length; i++) if (list[i][key] === id) return list[i]; return null; }
  function user() { return session ? by(S.users, 'user_id', session) : null; }
  function setServerUser(serverUser) {
    var existing = by(S.users, 'user_id', serverUser.user_id);
    var cleanUser = {
      user_id: serverUser.user_id,
      full_name: serverUser.full_name,
      username: serverUser.username,
      email: serverUser.email,
      role: serverUser.role,
      status: serverUser.status,
      created_at: serverUser.created_at
    };
    if (existing) Object.assign(existing, cleanUser);
    else S.users.push(cleanUser);
  }
  function role() { var u = user(); return u ? u.role : null; }
  function isManager() { return role() === 'admin' || role() === 'coordinator'; }
  function canModify(owner) { var u = user(); return isManager() || (u && owner === u.user_id); }
  function flash(t, m) { flashMsgs.push([t, m]); }
  function nextId(prefix, list, key) {
    var stem = prefix + YEAR, max = 0;
    list.forEach(function (r) { if (r[key].indexOf(stem) === 0) max = Math.max(max, parseInt(r[key].slice(stem.length), 10)); });
    return stem + String(max + 1).padStart(4, '0');
  }
  function audit(action, entity, id, details) {
    var u = user();
    S.activity.push({ log_id: nextId('LOG', S.activity, 'log_id'), user_id: u ? u.user_id : null, action: action, entity: entity, entity_id: id || null, details: details || null, ip_address: 'browser', created_at: new Date().toISOString().replace('T', ' ').slice(0, 19) });
  }
  function latestLogs() {
    var m = {};
    S.monitoring.forEach(function (l) { var c = m[l.planting_id]; if (!c || l.monitor_date > c.monitor_date || (l.monitor_date === c.monitor_date && l.monitoring_id > c.monitoring_id)) m[l.planting_id] = l; });
    return m;
  }
  function speciesOfBatch(bid) { var b = by(S.batches, 'batch_id', bid); return b ? by(S.species, 'species_id', b.species_id) : null; }
  function name(uid) { var u = by(S.users, 'user_id', uid); return u ? u.full_name : '—'; }
  function opt(v, label, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function parse() {
    var h = (location.hash || '#/').slice(1), q = h.split('?'), p = {};
    (q[1] || '').split('&').forEach(function (kv) { if (kv) { var a = kv.split('='); p[decodeURIComponent(a[0])] = decodeURIComponent((a[1] || '').replace(/\+/g, ' ')); } });
    return { route: q[0] || '/', p: p };
  }
  function link(route, p) {
    var q = Object.keys(p || {}).filter(function (k) { return p[k] !== '' && p[k] != null; }).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(p[k]); }).join('&');
    return '#' + route + (q ? '?' + q : '');
  }
  function pager(route, p, page, pages) {
    if (pages <= 1) return '';
    var out = '<div class="pager">';
    if (page > 1) out += '<a href="' + link(route, Object.assign({}, p, { p: page - 1 })) + '">&laquo; Prev</a> ';
    out += '<span>Page ' + page + ' of ' + pages + '</span>';
    if (page < pages) out += ' <a href="' + link(route, Object.assign({}, p, { p: page + 1 })) + '">Next &raquo;</a>';
    return out + '</div>';
  }
  function paginate(rows, p) { var pages = Math.max(1, Math.ceil(rows.length / PER)), page = Math.min(Math.max(parseInt(p.p || '1', 10) || 1, 1), pages); return { rows: rows.slice((page - 1) * PER, page * PER), page: page, pages: pages }; }
  function has(hay, q) { return !q || hay.join(' ').toLowerCase().indexOf(q.toLowerCase()) !== -1; }
  function badge(h) { return '<span class="badge b-' + esc(h) + '">' + esc(h) + '</span>'; }
  function denied() { return '<section class="card narrow"><h1>403 – Access denied</h1><p>Your role (<strong>' + esc(role()) + '</strong>) is not allowed to open this page.</p><p><a class="btn" href="#/dashboard">Back to dashboard</a></p></section>'; }

  // ---------- layout
  function layout(route, body) {
    var u = user(), nav = '';
    var items = [
    ['/dashboard', 'Dashboard'],
    ['/plantings', 'Plantings'],
    ['/monitoring', 'Monitoring'],
    ['/sites', 'Sites'],
    ['/species', 'Species'],
    ['/batches', 'Seedlings'],
    ['/reports', 'Reports'],
   
];

if (role() === 'admin') {
    items.push(['/planting-requests', 'Manage Requests']);
} else {
    items.push(['/my-requests', 'My Planting Requests']);
    items.push(['/planting-history', 'My Planting History']);
}
    if (role() === 'admin') items.push(['/users', 'Users'], ['/activity', 'Audit log']);
    if (u) {
      items.forEach(function (i) { nav += '<a href="#' + i[0] + '"' + (route === i[0] ? ' class="active"' : '') + '>' + i[1] + '</a>'; });
      nav += '<span class="who">' + esc(u.full_name) + ' <em class="role role-' + esc(u.role) + '">' + esc(u.role) + '</em></span><a class="btn-sm" href="#/logout">Log out</a>';
    } else {
      nav = '<a href="#/"' + (route === '/' ? ' class="active"' : '') + '>Home</a><a href="#/login"' + (route === '/login' ? ' class="active"' : '') + '>Log in</a><a class="btn-sm" href="#/register">Join as volunteer</a>';
    }
    var fl = flashMsgs.map(function (f) { return '<div class="alert alert-' + f[0] + '" role="status">' + esc(f[1]) + '</div>'; }).join(''); flashMsgs = [];
    return '<a class="skip" href="#main">Skip to content</a><header class="topbar"><div class="wrap bar"><a class="brand" href="' + (u ? '#/dashboard' : '#/') + '">' +
      '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="#e4f1d4"/><path d="M16 5c-4 3-7 6-7 10a7 7 0 0 0 5 6.6V27h4v-5.4A7 7 0 0 0 23 15c0-4-3-7-7-10z" fill="#2f7a35"/><path d="M16 12v10" stroke="#e4f1d4" stroke-width="1.6"/></svg><span>TPMS <small>Tree Planting Monitoring</small></span></a>' +
      '<button class="navtoggle" aria-label="Toggle menu" aria-expanded="false" aria-controls="mainnav"><span></span><span></span><span></span></button><nav id="mainnav" class="mainnav" aria-label="Main">' + nav + '</nav></div></header>' +
      '<main id="main" class="wrap">' + fl + body + '</main>'
  }

  // ---------- stats
  function stats() {
    var ll = latestLogs(), planted = 0, ma = 0, mp = 0, spSet = {}, siteSet = {};
    S.plantings.forEach(function (p) { planted += p.quantity; var l = ll[p.planting_id]; if (l) { ma += l.trees_alive; mp += p.quantity; } var sp = speciesOfBatch(p.batch_id); if (sp) spSet[sp.species_id] = 1; });
    return { planted: planted, plantings: S.plantings.length, alive: ma, monitored: mp, species: Object.keys(spSet).length,
      sites: S.sites.filter(function (s) { return s.status === 'Available' || s.status === 'Planting'; }).length,
      vols: S.users.filter(function (u) {
    return u.role === 'volunteer';
}).length };
  }
  function kpis(s, a, b, c, d) { return '<div class="grid g4" style="margin-bottom:20px"><div class="kpi"><b>' + a[0] + '</b><span>' + a[1] + '</span></div><div class="kpi"><b>' + b[0] + '</b><span>' + b[1] + '</span></div><div class="kpi"><b>' + c[0] + '</b><span>' + c[1] + '</span></div><div class="kpi"><b>' + d[0] + '</b><span>' + d[1] + '</span></div></div>'; }

  // ---------- pages
  var pages = {};
  pages['/'] = function () {
    var s = stats();
    return '<section class="hero"><h1>Every tree planted deserves to be tracked.</h1><p>TPMS helps barangays, schools and volunteer groups in Davao record planting activities, manage seedling stocks and monitor how many trees actually survive — site by site.</p><div class="cta">' +
      (user() ? '<a class="btn" href="#/dashboard">Open dashboard</a>' : '<a class="btn" href="#/register">Join as a volunteer</a><a class="btn ghost" href="#/login">Log in</a>') + '</div>' +
      '<svg class="art" viewBox="0 0 420 260" aria-hidden="true"><ellipse cx="210" cy="250" rx="230" ry="26" fill="#2a6a31" opacity=".6"/><g fill="#8fd05a"><path d="M90 60c-30 25-50 50-50 85a50 50 0 0 0 35 47v50h30v-50a50 50 0 0 0 35-47c0-35-20-60-50-85z" opacity=".9"/></g><g fill="#bfe58f"><path d="M230 20c-38 32-62 62-62 104a62 62 0 0 0 44 59v67h36v-67a62 62 0 0 0 44-59c0-42-24-72-62-104z"/></g><g fill="#6dbb45"><path d="M350 85c-24 20-40 40-40 68a40 40 0 0 0 28 38v39h24v-39a40 40 0 0 0 28-38c0-28-16-48-40-68z"/></g></svg></section>' +
      '<section class="section">' + kpis(s, [num(s.planted), 'Trees planted'], [pct(s.alive, s.monitored), 'Survival rate (monitored plantings)'], [num(s.sites), 'Active planting sites'], [num(s.species), 'Tree species planted']).replace(' style="margin-bottom:20px"', '') + '</section>' +
      '<section class="section"><h2>How it works</h2><ol class="steps"><li><h3>Register sites</h3><p>Coordinators map planting areas such as watersheds, riverbanks, mangrove shorelines and school grounds.</p></li><li><h3>Stock seedlings</h3><p>Nursery batches are logged per species so available stock is always known.</p></li><li><h3>Record plantings</h3><p>Volunteers log what was planted where. Stock is deducted automatically and safely.</p></li><li><h3>Monitor survival</h3><p>Follow-up visits record trees alive, height and health to measure real impact.</p></li></ol></section>';
  };
  pages['/login'] = function () {
    return '<section class="card narrow"><h1>Log in</h1><form data-form="login" novalidate><p><label for="identifier">Username or e-mail</label><input id="identifier" name="identifier" required autocomplete="username"></p><p><label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password"></p><p><button class="btn" type="submit">Log in</button></p></form><p class="hint">No account yet? <a href="#/register">Join as a volunteer</a>.</p></section>';
  };
  pages['/register'] = function () {
    return '<section class="card narrow"><h1>Join as a volunteer</h1><form data-form="register" novalidate><p><label for="full_name">Full name</label><input id="full_name" name="full_name" required maxlength="100"></p><p><label for="username">Username</label><input id="username" name="username" required minlength="3" maxlength="30" autocomplete="username"><small class="hint">3–30 characters: letters, numbers, dot, underscore or hyphen.</small></p><p><label for="email">E-mail</label><input id="email" name="email" type="email" required maxlength="190"></p><p><label for="password">Password (8+ characters)</label><input id="password" name="password" type="password" required minlength="8" data-strength></p><p><label for="password2">Confirm password</label><input id="password2" name="password2" type="password" required autocomplete="new-password"></p><p><button class="btn" type="submit">Create account</button></p></form><p class="hint">Already registered? <a href="#/login">Log in</a>. New accounts are always created as <strong>volunteer</strong>.</p></section>';
  };
  pages['/dashboard'] = function () {
      var s = stats(), u = user(), months = {}, health = { Excellent: 0, Good: 0, Fair: 0, Poor: 0 }, ll = latestLogs();
    S.plantings.forEach(function (p) { var k = p.planting_date.slice(0, 7); months[k] = (months[k] || 0) + p.quantity; });
    var keys = Object.keys(months).sort().slice(-12), maxM = Math.max.apply(null, keys.map(function (k) { return months[k]; }).concat([1]));
    S.monitoring.forEach(function (l) { health[l.health_status]++; });
    var ht = Math.max(1, S.monitoring.length);
        var low = S.batches.filter(function (b) { return b.quantity_available < 0.2 * b.quantity_total; }).sort(function (a, b) { return a.quantity_available - b.quantity_available; }).slice(0, 5);
    var recent = S.plantings.slice().sort(function (a, b) { return a.planting_date < b.planting_date ? 1 : a.planting_date > b.planting_date ? -1 : (a.planting_id < b.planting_id ? 1 : -1); }).slice(0, 8);
    var mine = '';
    if (role() === 'volunteer') { var mp = S.plantings.filter(function (p) { return p.planted_by === u.user_id; }); mine = '<div class="card"><h2>My contribution</h2><p>You have recorded <strong>' + num(mp.length) + '</strong> planting' + (mp.length === 1 ? '' : 's') + ' (<strong>' + num(mp.reduce(function (a, p) { return a + p.quantity; }, 0)) + '</strong> trees).</p></div>'; }
    return '<div class="pagehead"><div><h1>Dashboard</h1><p>Hello, ' + esc(u.full_name) + ' — here is how the planting programme is doing.</p></div><div class="actions"><a class="btn" href="#/plantings">+ Record planting</a><a class="btn ghost" href="#/monitoring">+ Monitoring visit</a></div></div>' +
      kpis(s, [num(s.planted), 'Trees planted (' + num(s.plantings) + ' records)'], [pct(s.alive, s.monitored), 'Survival rate (latest monitoring)'], [num(s.sites), 'Active sites'], [num(s.vols), 'Active volunteers']) + mine +
      '<div class="grid g2"><div class="card"><h2>Trees planted per month</h2>' + keys.map(function (k) { return '<div class="bar-row"><span class="lbl">' + k + '</span><span class="track"><i style="width:' + Math.round(months[k] / maxM * 100) + '%"></i></span><span class="val">' + num(months[k]) + '</span></div>'; }).join('') + '</div>' +
      '<div class="card"><h2>Tree health (all monitoring logs)</h2>' + ['Excellent', 'Good', 'Fair', 'Poor'].map(function (h) { return '<div class="bar-row"><span class="lbl">' + badge(h) + '</span><span class="track"><i style="width:' + Math.round(health[h] / ht * 100) + '%"></i></span><span class="val">' + health[h] + ' (' + Math.round(health[h] / ht * 100) + '%)</span></div>'; }).join('') +
      '<h3 style="margin-top:18px">Low seedling stock</h3>' + (low.map(function (b) { var sp = speciesOfBatch(b.batch_id); return '<div class="bar-row"><span class="lbl">' + esc(sp.common_name) + '</span><span class="track"><i style="width:' + Math.round(b.quantity_available / b.quantity_total * 100) + '%;background:#c98a00"></i></span><span class="val">' + num(b.quantity_available) + ' left</span></div>'; }).join('') || '<p class="hint">All batches are well stocked.</p>') + '</div></div>' +
      '<div class="card"><h2>Latest plantings</h2><div class="tablewrap"><table class="stack"><thead><tr><th>ID</th><th>Date</th><th>Species</th><th>Site</th><th class="num">Trees</th><th>By</th></tr></thead><tbody>' +
      recent.map(function (r) { var sp = speciesOfBatch(r.batch_id), st = by(S.sites, 'site_id', r.site_id); return '<tr><td data-label="ID"><code>' + r.planting_id + '</code></td><td data-label="Date">' + r.planting_date + '</td><td data-label="Species">' + esc(sp && sp.common_name) + '</td><td data-label="Site">' + esc(st && st.site_name) + '</td><td class="num" data-label="Trees">' + num(r.quantity) + '</td><td data-label="By">' + esc(name(r.planted_by)) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
  };

  
pages['/plantings'] = function (P) {
    var p = P.p, ll = latestLogs(), u = user();
    var edit = p.edit
    ? S.plantings.find(function (r) {
        return String(r.planting_id) === String(p.edit);
    })
    : null;
    console.log('Edit parameter:', p.edit);
console.log('Plantings:', S.plantings);
console.log('Selected record:', edit);

    if (edit && !canModify(edit.planted_by)) edit = null;

    var rows = S.plantings.map(function (r) {
        return {
            r: r,
            sp: speciesOfBatch(r.batch_id),
            st: by(S.sites, 'site_id', r.site_id),
            l: ll[r.planting_id]
        };
    })
    .filter(function (x) {
        return has([
            x.r.planting_id,
            x.sp && x.sp.common_name,
            x.st && x.st.site_name,
            name(x.r.planted_by)
        ], p.q) &&
        (!p.site || x.r.site_id === p.site) &&
        (p.mine !== '1' || x.r.planted_by === u.user_id);
    })
    .sort(function (a, b) {
        return a.r.planting_date < b.r.planting_date ? 1 :
            a.r.planting_date > b.r.planting_date ? -1 : 0;
    });

    var pg = paginate(rows, p);

var batches = (S.batches || []).filter(function (b) {
    return Number(b.quantity_available) > 0;
});
var sites = (S.sites || []).filter(function (s) { return s.status !== 'Closed' && s.status !== 'Fully Planted'; });

var form = '<details class="card" id="new"' + (edit ? ' open' : '') + '>' +
    '<summary>' + (edit ? 'Edit planting ' + edit.planting_id : '+ Record a new planting') + '</summary>' +
    '<form data-form="planting">' +
    '<input type="hidden" name="id" value="' + (edit ? edit.planting_id : '') + '">' +
    '<div class="fgrid">' +

    '<div><label>Planting date</label>' +
    '<input type="date" name="planting_date" required max="' + today() + '" value="' +
    (edit ? String(edit.planting_date).slice(0, 10) : today()) + '"></div>' +

    '<div><label>Seedling batch</label>' +
    '<select name="batch_id" ' + (edit ? 'disabled' : 'required') + '>' +
    '<option value="">Choose a batch...</option>' +
    batches.map(function (b) {
        return opt(b.batch_id, b.batch_id + ' - ' + b.quantity_available + ' available');
    }).join('') +
    '</select></div>' +

    '<div><label>Planting site</label>' +
    '<select name="site_id" required>' +
    '<option value="">Choose a site...</option>' +
    sites.map(function (s) {
        return opt(s.site_id, s.site_name, edit && edit.site_id === s.site_id);
    }).join('') +
    '</select></div>' +

    '<div><label>Quantity planted</label>' +
    '<input type="number" name="quantity" min="1" required value="' +
    (edit ? edit.quantity : '') + '"></div>' +

    '<div class="full"><label>Notes</label>' +
    '<input type="text" name="notes" value="' +
    esc(edit ? edit.notes || '' : '') + '"></div>' +

    '</div><p class="actions">' +
    '<button class="btn" type="submit">' +
    (edit ? 'Save changes' : 'Record planting') +
    '</button>' +
    (edit ? '<a class="btn ghost" href="#/plantings">Cancel</a>' : '') +
    '</p></form></details>';


   

    return '<div class="pagehead"><div><h1>Plantings</h1><p>' +
    num(rows.length) + ' planting records</p></div></div>' +

    form +

    '<form class="filters" data-form="filter" data-route="/plantings">' +
        '<input type="search" name="q" placeholder="Search species, site, planter, ID..." value="' +
        esc(p.q || '') + '">' +
        '<select name="site"><option value="">All sites</option>' +
        (sites || []).map(function (s) {
            return opt(s.site_id, s.site_name, p.site === s.site_id);
        }).join('') +
        '</select>' +
        (role() === 'volunteer'
            ? '<select name="mine"><option value="">All records</option><option value="1"' +
              (p.mine === '1' ? ' selected' : '') + '>My records</option></select>'
            : '') +
        '<button class="btn" type="submit">Filter</button></form>' +

        '<div class="card"><div class="tablewrap">' +
        '<table class="stack"><thead><tr>' +
        '<th>ID</th><th>Date</th><th>Species</th><th>Site</th>' +
        '<th class="num">Planted</th><th class="num">Alive (latest)</th>' +
        '<th>Planted by</th><th></th></tr></thead><tbody>' +

        (pg.rows.map(function (x) {
            var r = x.r;
            var isEditing = edit && String(edit.planting_id) === String(r.planting_id);

            if (isEditing) {
                return '<tr>' +
                    '<td data-label="ID"><code>' + r.planting_id + '</code></td>' +

                    '<td data-label="Date">' +
                    '<input type="date" name="planting_date" form="editPlantingForm" required value="' +
                    String(r.planting_date).slice(0, 10) + '" max="' + today() + '">' +
                    '</td>' +

                    '<td data-label="Species">' +
                    esc(x.sp && x.sp.common_name) +
                    '<br><small class="hint">' + esc(r.batch_id) + '</small></td>' +

                    '<td data-label="Site"><select name="site_id" form="editPlantingForm" required>' +
                    sites.map(function (s) {
                        return opt(s.site_id, s.site_name, s.site_id === r.site_id);
                    }).join('') +
                    '</select></td>' +

                    '<td class="num" data-label="Planted">' +
                    '<input type="number" name="quantity" form="editPlantingForm" min="1" required value="' +
                    r.quantity + '">' +
                    '</td>' +

                    '<td class="num" data-label="Alive">' +
                    (x.l ? num(x.l.trees_alive) + ' ' + badge(x.l.health_status) :
                    '<span class="hint">not monitored</span>') +
                    '</td>' +

                    '<td data-label="Planted by">' + esc(name(r.planted_by)) + '</td>' +

                    '<td class="actions">' +
                    '<form id="editPlantingForm" data-form="planting">' +
                    '<input type="hidden" name="id" value="' + r.planting_id + '">' +
                    '<button class="btn small" type="submit">Save</button>' +
                    '<a class="btn small ghost" href="#/plantings">Cancel</a>' +
                    '</form></td></tr>';
            }

            return '<tr>' +
                '<td data-label="ID"><code>' + r.planting_id + '</code></td>' +
                '<td data-label="Date">' + String(r.planting_date).slice(0, 10) + '</td>' +
                '<td data-label="Species">' + esc(x.sp && x.sp.common_name) +
                '<br><small class="hint">' + esc(r.batch_id) + '</small></td>' +
                '<td data-label="Site">' + esc(x.st && x.st.site_name) +
                '<br><small class="hint">' + esc(x.st && x.st.municipality) + '</small></td>' +
                '<td class="num" data-label="Planted">' + num(r.quantity) + '</td>' +
                '<td class="num" data-label="Alive">' +
                (x.l ? num(x.l.trees_alive) + ' ' + badge(x.l.health_status) :
                '<span class="hint">not monitored</span>') +
                '</td>' +
                '<td data-label="Planted by">' + esc(name(r.planted_by)) + '</td>' +
                '<td class="actions">' +
                '<a class="btn small ghost" href="#/monitoring?planting=' + r.planting_id + '">Monitor</a>' +
                (canModify(r.planted_by)
                    ? '<a class="btn small ghost" href="' +
                      link('/plantings', { edit: r.planting_id }) +
                      '">Edit</a><button class="btn small danger" data-del="planting" data-id="' +
                      r.planting_id +
                      '" data-confirm="Delete this planting? Seedlings return to stock and its monitoring logs are deleted.">Delete</button>'
                    : '') +
                '</td></tr>';
        }).join('') || '<tr><td colspan="8" class="empty">No plantings match your filters.</td></tr>') +

        '</tbody></table></div>' + pager('/plantings', p, pg.page, pg.pages) + '</div>';
};


  pages['/monitoring'] = function (P) {
    var p = P.p, u = user(), edit = p.edit ? by(S.monitoring, 'monitoring_id', p.edit) : null;
    if (edit && !canModify(edit.monitored_by)) edit = null;
    var rows = S.monitoring.slice().sort(function (a, b) { return a.monitor_date < b.monitor_date ? 1 : a.monitor_date > b.monitor_date ? -1 : (a.monitoring_id < b.monitoring_id ? 1 : -1); })
      .filter(function (l) { var pl = by(S.plantings, 'planting_id', l.planting_id), sp = pl && speciesOfBatch(pl.batch_id); return has([l.monitoring_id, l.planting_id, sp && sp.common_name, name(l.monitored_by)], p.q) && (!p.planting_filter || l.planting_id === p.planting_filter); });
    var pg = paginate(rows, p), sel = (edit && edit.planting_id) || p.planting || '';
    var form = '<details class="card" id="new"' + (edit || p.planting ? ' open' : '') + '><summary>' + (edit ? 'Edit visit ' + edit.monitoring_id : '+ Record a monitoring visit') + '</summary><form data-form="monitoring"><input type="hidden" name="id" value="' + (edit ? edit.monitoring_id : '') + '"><div class="fgrid">' +
      '<div class="full"><label for="planting_id">Planting</label><select id="planting_id" name="planting_id" required' + (edit ? ' disabled' : '') + '><option value="">Choose a planting&hellip;</option>' + S.plantings.filter(function (pl) {
    return !p.planting ||
        String(pl.planting_id) === String(p.planting);
}).slice().sort(function (a, b) {
    return a.planting_date < b.planting_date ? 1 : -1;
}).slice(0, 150).map(function (pl) { var sp = speciesOfBatch(pl.batch_id), st = by(S.sites, 'site_id', pl.site_id); return opt(pl.planting_id, pl.planting_id + ' · ' + (sp ? sp.common_name : '') + ' · ' + (st ? st.site_name : '') + ' · ' + pl.quantity + ' planted', String(sel) === String(pl.planting_id));}).join('') + '</select></div>' +
      '<div><label for="monitor_date">Visit date</label><input id="monitor_date" name="monitor_date" type="date" max="' + today() + '" required value="' + (edit ? edit.monitor_date : today()) + '"></div>' +
      '<div><label for="trees_alive">Trees alive</label><input id="trees_alive" name="trees_alive" type="number" min="0" required value="' + (edit ? edit.trees_alive : '') + '"></div>' +
      '<div><label for="avg_height_cm">Average height (cm)</label><input id="avg_height_cm" name="avg_height_cm" type="number" min="0" step="0.1" required value="' + (edit ? edit.avg_height_cm : '') + '"></div>' +
      '<div><label for="health_status">Health</label><select id="health_status" name="health_status">' + ['Excellent', 'Good', 'Fair', 'Poor'].map(function (h) { return opt(h, h, edit && edit.health_status === h); }).join('') + '</select></div>' +
      '<div class="full"><label for="remarks">Remarks</label><input id="remarks" name="remarks" maxlength="255" value="' + esc(edit ? edit.remarks : '') + '"></div></div><p class="actions"><button class="btn" type="submit">' + (edit ? 'Save changes' : 'Save visit') + '</button>' + (edit ? '<a class="btn ghost" href="#/monitoring">Cancel</a>' : '') + '</p></form></details>';
    return '<div class="pagehead"><div><h1>Monitoring logs</h1><p>' + num(rows.length) + ' visit' + (rows.length === 1 ? '' : 's') + ' recorded</p></div></div>' + form +
      '<form class="filters" data-form="filter" data-route="/monitoring"><input type="search" name="q" placeholder="Search species, planting ID, monitor&hellip;" value="' + esc(p.q || '') + '" aria-label="Search"><button class="btn" type="submit">Filter</button></form>' +
      '<div class="card"><div class="tablewrap"><table class="stack"><thead><tr><th>ID</th><th>Date</th><th>Planting</th><th class="num">Alive / planted</th><th class="num">Height</th><th>Health</th><th>By</th><th></th></tr></thead><tbody>' +
      (pg.rows.map(function (l) { var pl = by(S.plantings, 'planting_id', l.planting_id), sp = pl && speciesOfBatch(pl.batch_id); return '<tr><td data-label="ID"><code>' + l.monitoring_id + '</code></td><td data-label="Date">' + l.monitor_date + '</td><td data-label="Planting">' + l.planting_id + '<br><small class="hint">' + esc(sp && sp.common_name) + '</small></td><td csellass="num" data-label="Alive">' + num(l.trees_alive) + ' / ' + num(pl && pl.quantity) + '</td><td class="num" data-label="Height">' + l.avg_height_cm + ' cm</td><td data-label="Health">' + badge(l.health_status) + '</td><td data-label="By">' + esc(name(l.monitored_by)) + '</td><td class="actions">' +
        (canModify(l.monitored_by) ? '<a class="btn small ghost" href="' + link('/monitoring', { edit: l.monitoring_id }) + '">Edit</a><button class="btn small danger" data-del="monitoring" data-id="' + l.monitoring_id + '" data-confirm="Delete this monitoring log?">Delete</button>' : '') + '</td></tr>'; }).join('') || '<tr><td colspan="8" class="empty">No monitoring logs found.</td></tr>') + '</tbody></table></div>' + pager('/monitoring', p, pg.page, pg.pages) + '</div>';
  };

  var SITE_TYPES = ['Upland Reforestation', 'Watershed', 'Riverbank', 'Coastal / Mangrove', 'School Ground', 'Agroforestry Farm', 'Park / Roadside'], SITE_STATUS = ['Available', 'Planting', 'Fully Planted', 'Closed'];

  // Keep existing values from the sample data, while providing choices for new species.
  var CATS = ['Native', 'Fruit-bearing', 'Timber', 'Other'];
  var GROWTH = ['Slow', 'Moderate', 'Fast'];
  S.species.forEach(function (sp) {
    if (sp.category && CATS.indexOf(sp.category) === -1) CATS.push(sp.category);
    if (sp.growth_rate && GROWTH.indexOf(sp.growth_rate) === -1) GROWTH.push(sp.growth_rate);
  });

 
pages['/sites'] = function (P) {
    var p = P.p;
    var edit = isManager() && p.edit
        ? by(S.sites, 'site_id', p.edit)
        : null;

    var query = (p.q || '').toLowerCase().trim();

    var rows = S.sites.filter(function (s) {
        return has([
            s.site_id,
            s.site_name,
            s.municipality,
            s.site_type
        ], p.q) && (!p.status || s.status === p.status);
    });

    var suggestions = query
        ? S.sites.filter(function (s) {
            return [
                s.site_id,
                s.site_name,
                s.municipality,
                s.site_type
            ].some(function (v) {
                return String(v || '').toLowerCase().includes(query);
            });
        }).slice(0, 6)
        : [];

    var pg = paginate(rows, p);

    var form = isManager()
        ? '<details class="card"' + (edit ? ' open' : '') + '>' +
          '<summary>' + (edit ? 'Edit site ' + edit.site_id : '+ Add a planting site') + '</summary>' +
          '<form data-form="site">' +
          '<input type="hidden" name="id" value="' + (edit ? edit.site_id : '') + '">' +
          '<div class="fgrid">' +
          '<div class="full"><label for="site_name">Site name</label>' +
          '<input id="site_name" name="site_name" required maxlength="120" value="' + esc(edit ? edit.site_name : '') + '"></div>' +
          '<div><label for="municipality">Municipality</label>' +
          '<input id="municipality" name="municipality" required value="' + esc(edit ? edit.municipality : 'Davao City') + '"></div>' +
          '<div><label for="site_type">Site type</label>' +
          '<select id="site_type" name="site_type">' +
          SITE_TYPES.map(function (t) {
              return opt(t, t, edit && edit.site_type === t);
          }).join('') +
          '</select></div>' +
          '<div><label for="area_hectares">Area (hectares)</label>' +
          '<input id="area_hectares" name="area_hectares" type="number" step="0.01" min="0.01" required value="' + (edit ? edit.area_hectares : '1') + '"></div>' +
          '<div><label for="status">Status</label>' +
          '<select id="status" name="status">' +
          SITE_STATUS.map(function (t) {
              return opt(t, t, edit && edit.status === t);
          }).join('') +
          '</select></div></div>' +
          '<p class="actions"><button class="btn" type="submit">' + (edit ? 'Save changes' : 'Add site') + '</button>' +
          (edit ? '<a class="btn ghost" href="#/sites">Cancel</a>' : '') +
          '</p></form></details>'
        : '';

    var suggestionBox = suggestions.length
        ? '<div class="card" style="margin-top:-10px;padding:10px">' +
          suggestions.map(function (s) {
              return '<a href="' + link('/sites', {
                  q: s.site_name,
                  status: p.status || ''
              }) + '" style="display:block;padding:10px;border-bottom:1px solid var(--border)">' +
              '<strong>' + esc(s.site_name) + '</strong><br>' +
              '<small class="hint">' + esc(s.municipality) + ' · ' +
              esc(s.site_type) + ' · ' + esc(s.status) + '</small></a>';
          }).join('') +
          '</div>'
        : (query
            ? '<p class="hint">No matching planting sites found.</p>'
            : '');

    return '<div class="pagehead"><div><h1>Planting sites</h1><p>' +
        num(rows.length) + ' site' + (rows.length === 1 ? '' : 's') +
        '</p></div></div>' +

        form +

        '<form class="filters" data-form="filter" data-route="/sites">' +
        '<input type="search" name="q" placeholder="Search planting sites..." value="' + esc(p.q || '') + '">' +
        '<select name="status" aria-label="Status"><option value="">All statuses</option>' +
        SITE_STATUS.map(function (t) {
            return opt(t, t, p.status === t);
        }).join('') +
        '</select><button class="btn" type="submit">Search</button></form>' +
        '<div id="site-suggestions"></div>' +

        suggestionBox +

        '<div class="card"><div class="tablewrap"><table class="stack">' +
        '<thead><tr><th>ID</th><th>Site</th><th>Type</th><th class="num">Area (ha)</th><th>Status</th><th>Coordinator</th><th></th></tr></thead><tbody>' +

        pg.rows.map(function (s) {
            return '<tr><td data-label="ID"><code>' + s.site_id + '</code></td>' +
            '<td data-label="Site">' + esc(s.site_name) + '<br><small class="hint">' + esc(s.municipality) + '</small></td>' +
            '<td data-label="Type">' + esc(s.site_type) + '</td>' +
            '<td class="num" data-label="Area">' + s.area_hectares + '</td>' +
            '<td data-label="Status"><span class="badge">' + esc(s.status) + '</span></td>' +
            '<td data-label="Coordinator">' + esc(name(s.coordinator_id)) + '</td>' +
            '<td class="actions">' +
            (isManager()
                ? '<a class="btn small ghost" href="' + link('/sites', { edit: s.site_id }) + '">Edit</a>' +
                  '<button class="btn small danger" data-del="site" data-id="' + s.site_id + '" data-confirm="Delete this site?">Delete</button>'
                : '') +
            '</td></tr>';
        }).join('') +

        '</tbody></table></div>' +
        pager('/sites', p, pg.page, pg.pages) +
        '</div>';
};


  pages['/species'] = function (P) {
    var p = P.p;
    var edit = isManager() && p.edit ? by(S.species, 'species_id', p.edit) : null;

    function speciesSiteIds(sp) {
      if (Array.isArray(sp.site_ids)) return sp.site_ids.slice();
      var ids = [];
      S.plantings.forEach(function (pl) {
        var bt = by(S.batches, 'batch_id', pl.batch_id);
        if (bt && bt.species_id === sp.species_id && ids.indexOf(pl.site_id) === -1) ids.push(pl.site_id);
      });
      return ids;
    }
    function siteLabels(sp) {
      var ids = speciesSiteIds(sp);
      var labels = ids.map(function (id) {
        var st = by(S.sites, 'site_id', id);
        return st ? st.site_name + ' (' + st.municipality + ')' : null;
      }).filter(Boolean);
      return labels.length ? labels.join(' • ') : 'No location assigned';
    }
    var selectedSites = edit ? speciesSiteIds(edit) : [];
    var siteOptions = S.sites.slice().sort(function (a, b) {
      return a.site_name < b.site_name ? -1 : 1;
    }).map(function (st) {
      var label = st.site_name + ' — ' + st.municipality + ' [' + st.status + ']';
      return '<option value="' + esc(st.site_id) + '"' +
        (selectedSites.indexOf(st.site_id) !== -1 ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
    var rows = S.species.filter(function (s) {
      return has([s.species_id, s.common_name, s.scientific_name, siteLabels(s)], p.q) &&
        (!p.category || s.category === p.category);
    }), pg = paginate(rows, p); 
        var form = isManager() ? '<details class="card"' + (edit ? ' open' : '') + '><summary>' +
      (edit ? 'Edit species ' + edit.species_id : '+ Add a species') +
      '</summary><form data-form="species"><input type="hidden" name="id" value="' +
      (edit ? edit.species_id : '') + '"><div class="fgrid">' +
      '<div><label for="common_name">Common name</label><input id="common_name" name="common_name" required maxlength="80" value="' +
      esc(edit ? edit.common_name : '') + '"></div>' +
      '<div><label for="scientific_name">Scientific name</label><input id="scientific_name" name="scientific_name" required maxlength="120" value="' +
      esc(edit ? edit.scientific_name : '') + '"></div>' +
      '<div><label for="category">Category</label><select id="category" name="category">' +
      CATS.map(function (t) { return opt(t, t, edit && edit.category === t); }).join('') + '</select></div>' +
      '<div><label for="growth_rate">Growth rate</label><select id="growth_rate" name="growth_rate">' +
      GROWTH.map(function (t) { return opt(t, t, edit && edit.growth_rate === t); }).join('') + '</select></div>' +
      '<div><label for="maturity_years">Years to maturity</label><input id="maturity_years" name="maturity_years" type="number" min="1" max="200" required value="' +
      (edit ? edit.maturity_years : '5') + '"></div>' +
      '<div class="full"><label for="site_ids">Planting locations</label>' +
      '<select id="site_ids" name="site_ids" multiple size="5" aria-describedby="site-help">' + siteOptions + '</select>' +
      '<small id="site-help" class="hint">Select one or more sites. Hold Ctrl (Windows) or Command (Mac) to select multiple locations. You can change these later by editing the species.</small></div>' +
      '</div><p class="actions"><button class="btn" type="submit">' +
      (edit ? 'Save changes' : 'Add species') + '</button>' +
      (edit ? '<a class="btn ghost" href="#/species">Cancel</a>' : '') +
      '</p></form></details>' : '';
    return '<div class="pagehead"><div><h1>Tree species</h1><p>' + num(rows.length) +
      ' species</p></div></div>' + form +
      '<form class="filters" data-form="filter" data-route="/species"><input type="search" name="q" placeholder="Search species or planting location&hellip;" value="' +
      esc(p.q || '') + '"><select name="category"><option value="">All categories</option>' +
      CATS.map(function (t) { return opt(t, t, p.category === t); }).join('') +
      '</select><button class="btn" type="submit">Filter</button></form>' +
      '<div class="card"><div class="tablewrap"><table class="stack"><thead><tr><th>ID</th><th>Species</th><th>Category</th><th>Growth</th><th class="num">Maturity (yrs)</th><th>Planting locations</th><th></th></tr></thead><tbody>' +
      pg.rows.map(function (s) {
        return '<tr><td data-label="ID"><code>' + esc(s.species_id) + '</code></td>' +
          '<td data-label="Species">' + esc(s.common_name) + '<br><small class="hint"><em>' + esc(s.scientific_name) + '</em></small></td>' +
          '<td data-label="Category">' + esc(s.category) + '</td><td data-label="Growth">' + esc(s.growth_rate) +
          '</td><td class="num" data-label="Maturity">' + esc(s.maturity_years) +
          '</td><td data-label="Planting locations">' + esc(siteLabels(s)) + '</td><td class="actions">' +
          (isManager() ? '<a class="btn small ghost" href="' + link('/species', { edit: s.species_id }) +
          '">Edit</a><button class="btn small danger" data-del="species" data-id="' + esc(s.species_id) +
          '" data-confirm="Delete this species?">Delete</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + pager('/species', p, pg.page, pg.pages) + '</div>';
  };

  
pages['/batches'] = function (P) {
  var p = P.p;

  // Find the batch selected for editing
  var edit = isManager() && p.edit
    ? by(S.batches, 'batch_id', p.edit)
    : null;

  // Get and filter seedling batches
  var rows = S.batches.slice()
    .sort(function (a, b) {
      return a.date_received < b.date_received ? 1 : -1;
    })
    .filter(function (b) {
      var sp = speciesOfBatch(b.batch_id);
      return has([
        b.batch_id,
        sp && sp.common_name,
        b.source_nursery
      ], p.q);
    });

  var pg = paginate(rows, p);

  // Calculate how many seedlings have already been planted
  var plantedQty = edit ? plantedFrom(edit.batch_id) : 0;

  // Add/Edit Seedling Form
  var form = isManager()
    ? '<details class="card"' + (edit ? ' open' : '') + '>' +
      '<summary>' +
      (edit ? 'Edit Seedling Batch ' + esc(edit.batch_id) : '+ Receive a Seedling Batch') +
      '</summary>' +

      '<form data-form="batch">' +

      (edit
        ? '<input type="hidden" name="id" value="' + esc(edit.batch_id) + '">'
        : '') +

      '<div class="fgrid">' +

      '<div>' +
      '<label for="species_id">Species</label>' +
      '<select id="species_id" name="species_id" required>' +
      '<option value="">Choose species...</option>' +
      S.species.slice().sort(function (a, b) {
        return a.common_name < b.common_name ? -1 : 1;
      }).map(function (s) {
        return opt(
          s.species_id,
          s.common_name,
          !!edit && edit.species_id === s.species_id
        );
      }).join('') +
      '</select>' +
      '</div>' +

      '<div>' +
      '<label for="source_nursery">Source Nursery</label>' +
      '<input id="source_nursery" name="source_nursery" required value="' +
      esc(edit ? edit.source_nursery : '') + '">' +
      '</div>' +

      '<div>' +
      '<label for="date_received">Date Received</label>' +
      '<input id="date_received" name="date_received" type="date" max="' +
      today() + '" value="' +
      (edit ? esc(edit.date_received) : today()) + '" required>' +
      '</div>' +

      '<div>' +
      '<label for="quantity_total">Total Quantity Received</label>' +
      '<input id="quantity_total" name="quantity_total" type="number" min="' +
      Math.max(1, plantedQty) + '" value="' +
      (edit ? edit.quantity_total : '') + '" required>' +

      (edit
        ? '<small class="hint">' +
          num(plantedQty) +
          ' seedlings have already been planted. Total quantity cannot be lower than this amount.' +
          '</small>'
        : '') +

      '</div>' +

      '</div>' +

      '<p class="actions">' +
      '<button class="btn" type="submit">' +
      (edit ? 'Save Changes' : 'Add Batch') +
      '</button>' +

      (edit
        ? '<a class="btn ghost" href="#/batches">Cancel</a>'
        : '') +

      '</p>' +

      '</form>' +
      '</details>'
    : '';

  // Seedling Inventory Table
  return '<div class="pagehead">' +
    '<div>' +
    '<h1>Seedling Inventory</h1>' +
    '<p>' + num(rows.length) + ' batches</p>' +
    '</div>' +

    (isManager()
      ? '<div class="actions">' +
        '<button class="btn ghost" data-reconcile="1" data-confirm="Recalculate available stock for ALL batches?">' +
        'Reconcile Stock' +
        '</button>' +
        '</div>'
      : '') +

    '</div>' +

    form +

    '<form class="filters" data-form="filter" data-route="/batches">' +
    '<input type="search" name="q" placeholder="Search species, batch, nursery..." value="' +
    esc(p.q || '') + '">' +
    '<button class="btn" type="submit">Search</button>' +
    '</form>' +

    '<div class="card">' +
    '<div class="tablewrap">' +
    '<table class="stack">' +

    '<thead>' +
    '<tr>' +
    '<th>Batch ID</th>' +
    '<th>Species</th>' +
    '<th>Source Nursery</th>' +
    '<th>Date</th>' +
    '<th>Time</th>' +
   '<th>Quantity</th>' +
'<th>Started At</th>' +
'<th>Finished At</th>' +
'<th>Status</th>' +
'<th>Action</th>' +
    '</tr>' +
    '</thead>' +

    '<tbody>' +

    pg.rows.map(function (b) {
      var sp = speciesOfBatch(b.batch_id);

      return '<tr>' +

        '<td data-label="Batch ID">' +
        '<code>' + esc(b.batch_id) + '</code>' +
        '</td>' +

        '<td data-label="Species">' +
        esc(sp && sp.common_name) +
        '</td>' +

        '<td data-label="Source Nursery">' +
        esc(b.source_nursery) +
        '</td>' +

        '<td data-label="Date Received">' +
        esc(b.date_received) +
        '</td>' +

        '<td class="num" data-label="Total Seedlings">' +
        num(b.quantity_total) +
        '</td>' +

        '<td class="num" data-label="Available Seedlings">' +
        num(b.quantity_available) +
        '</td>' +

        '<td class="actions">' +

        (isManager()
          ? '<a class="btn small ghost" href="' +
            link('/batches', { edit: b.batch_id }) +
            '">Edit</a>' +

            '<button class="btn small danger" data-del="batch" data-id="' +
            esc(b.batch_id) +
            '" data-confirm="Delete this seedling batch?">' +
            'Delete' +
            '</button>'
          : '') +

        '</td>' +

        '</tr>';
    }).join('') ||

    '<tr><td colspan="7" class="empty">No seedling batches found.</td></tr>' +

    '</tbody>' +
    '</table>' +
    '</div>' +
    pager('/batches', p, pg.page, pg.pages) +
    '</div>';
};


  pages['/reports'] = function () {
    var ll = latestLogs(), agg = function (keyFn) { var m = {}; S.plantings.forEach(function (pl) { var k = keyFn(pl); if (k == null) return; var o = m[k] || (m[k] = { k: k, n: 0, planted: 0, mp: 0, ma: 0 }); o.n++; o.planted += pl.quantity; var l = ll[pl.planting_id]; if (l) { o.mp += pl.quantity; o.ma += l.trees_alive; } }); return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.planted - a.planted; }); };
    var tbl = function (title, first, rows) { return '<div class="card"><h2>' + title + '</h2><div class="tablewrap"><table class="stack"><thead><tr><th>' + first + '</th><th class="num">Plantings</th><th class="num">Trees planted</th><th class="num">Survival</th></tr></thead><tbody>' + rows.map(function (r) { return '<tr><td data-label="' + first + '">' + esc(r.k) + '</td><td class="num" data-label="Plantings">' + r.n + '</td><td class="num" data-label="Planted">' + num(r.planted) + '</td><td class="num" data-label="Survival">' + pct(r.ma, r.mp) + '</td></tr>'; }).join('') + '</tbody></table></div></div>'; };
    var unm = S.plantings.filter(function (p) { return !ll[p.planting_id]; }).length;
    return '<div class="pagehead"><div><h1>Reports</h1><p>Survival is computed from the latest monitoring log of each planting. ' + num(unm) + ' planting records have not been monitored yet.</p></div></div>' +
      tbl('Top species planted', 'Species', agg(function (pl) { var sp = speciesOfBatch(pl.batch_id); return sp && sp.common_name; }).slice(0, 15)) +
      tbl('By municipality', 'Municipality', agg(function (pl) { var s = by(S.sites, 'site_id', pl.site_id); return s && s.municipality; })) +
      tbl('By site type', 'Site type', agg(function (pl) { var s = by(S.sites, 'site_id', pl.site_id); return s && s.site_type; })) +
      tbl('Top planters', 'Planter', agg(function (pl) { return name(pl.planted_by); }).slice(0, 10));
  };

  

pages['/my-requests'] = function () {
    var siteOptions = S.sites.map(function (s) {
        return '<option value="' + esc(s.site_id) + '">' +
            esc(s.site_name) +
            '</option>';
    }).join('');

   
var speciesOptions = S.species.map(function (s) {
    var available = S.batches
        .filter(function (b) {
            return b.species_id === s.species_id;
        })
        .reduce(function (total, b) {
            return total + Number(b.quantity_available || 0);
        }, 0);

    return '<option value="' + esc(s.species_id) + '">' +
        esc(s.common_name) +
        ' (' + available + ' available)' +
        '</option>';
}).join('');


    return '<div class="pagehead">' +
        '<div><h1>My Planting Requests</h1>' +
        '<p>Request a planting appointment at one of our planting sites.</p></div>' +
        '</div>' +

        '<div class="card">' +
        '<h2>Request a Planting Appointment</h2>' +

        '<form data-form="plantingRequest">' +

        '<label>Planting Site</label>' +
        '<select name="site_id" required>' +
        '<option value="">Select a planting site</option>' +
        siteOptions +
        '</select>' +

        '<label>Seedling Species</label>' +
        '<select name="species_id" required>' +
        '<option value="">Select a seedling species</option>' +
        speciesOptions +
        '</select>' +

        '<label>Preferred Date</label>' +
        '<input type="date" name="requested_date" min="' + today() + '" required>' +

        '<label>Preferred Time</label>' +
        '<input type="time" name="requested_time" required>' +

        '<label>Number of Seedlings</label>' +
        '<input type="number" name="seedling_quantity" min="1" required>' +

        '<label>Message (Optional)</label>' +
        '<textarea name="message" rows="4" maxlength="5000" placeholder="Additional details..."></textarea>' +

        '<button class="btn" type="submit">Submit Planting Request</button>' +

        '</form>' +
        '</div>' +

        '<div class="card">' +
        '<h2>My Submitted Requests</h2>' +
        '<div id="my-requests-list">' +
        '<p>Loading your requests...</p>' +
        '</div>' +
        '</div>';
};
// My Planting History page.
pages['/planting-history'] = function () {
    return '<div class="pagehead">' +
        '<div>' +
        '<h1>My Planting History</h1>' +
        '<p>View your completed and ongoing planting activities.</p>' +
        '</div>' +
        '</div>' +

        '<div class="card">' +
        '<h2>My Planting Records</h2>' +
        '<div id="my-planting-history-list">' +
        '<p>Loading your planting history...</p>' +
        '</div>' +
        '</div>';
};

pages['/planting-requests'] = function () {
    return '<div class="pagehead">' +
        '<div><h1>Manage Planting Requests</h1>' +
        '<p>Review and manage planting appointment requests.</p></div>' +
        '</div>' +

        '<div class="card">' +
        '<h2>All Planting Requests</h2>' +
        '<div id="admin-planting-requests-list">' +
        '<p>Loading planting requests...</p>' +
        '</div>' +
        '</div>';
};


  var ROLES = ['admin', 'coordinator', 'volunteer'];
  pages['/users'] = function (P) {
    if (role() !== 'admin') return denied();
    var p = P.p, rows = S.users.filter(function (u) { return has([u.user_id, u.full_name, u.email, u.role], p.q); }), pg = paginate(rows, p), me = user();
    return '<div class="pagehead"><div><h1>User management</h1><p>' + num(rows.length) + ' accounts</p></div></div><form class="filters" data-form="filter" data-route="/users"><input type="search" name="q" placeholder="Search name, e-mail, role&hellip;" value="' + esc(p.q || '') + '"><button class="btn" type="submit">Filter</button></form>' +
      '<div class="card"><div class="tablewrap"><table class="stack"><thead><tr><th>ID</th><th>Name</th><th>E-mail</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>' +
      pg.rows.map(function (u) { var self = u.user_id === me.user_id; return '<tr><td data-label="ID"><code>' + u.user_id + '</code></td><td data-label="Name">' + esc(u.full_name) + '</td><td data-label="E-mail">' + esc(u.email) + '</td><td data-label="Role"><select data-userrole="' + u.user_id + '"' + (self ? ' disabled' : '') + '>' + ROLES.map(function (r) { return opt(r, r, u.role === r); }).join('') + '</select></td><td data-label="Status"><span class="badge">' + u.status + '</span></td><td class="actions">' + (self ? '<span class="hint">you</span>' : '<button class="btn small ghost" data-toggle="' + u.user_id + '">' + (u.status === 'active' ? 'Deactivate' : 'Activate') + '</button>') + '</td></tr>'; }).join('') + '</tbody></table></div>' + pager('/users', p, pg.page, pg.pages) + '</div>';
  };
  pages['/activity'] = function (P) {
  
  if (role() !== 'admin') return denied();

  var p = P.p;
  var me = user();

  var rows = S.activity.slice().reverse().filter(function (a) {
    return has([
      a.action,
      a.entity,
      a.entity_id,
      a.details,
      name(a.user_id)
    ], p.q);
  });

  var pg = paginate(rows, p);

  return '<div class="pagehead"><div><h1>Audit log</h1><p>' +
    num(rows.length) + ' entries</p></div></div>' +

    '<form class="filters" data-form="filter" data-route="/activity">' +
    '<input type="search" name="q" placeholder="Search action, entity, user..." value="' +
    esc(p.q || '') + '">' +
    '<button class="btn" type="submit">Filter</button></form>' +

    '<div class="card"><div class="tablewrap">' +
    '<table class="stack"><thead><tr>' +
    '<th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th>' +
    '</tr></thead><tbody>' +

    pg.rows.map(function (a) {
      var account = a.user_id ? by(S.users, 'user_id', a.user_id) : null;

      var deleteButton = account && account.user_id !== me.user_id
        ? '<button class="btn small ghost" data-del="user" data-id="' +
          esc(account.user_id) +
          '" data-confirm="Are you sure you want to permanently delete the account of ' +
          esc(account.full_name) + '? This action cannot be undone.">Delete Account</button>'
        : '';

      return '<tr>' +
        '<td data-label="When">' + esc(a.created_at) + '</td>' +
        '<td data-label="User">' +
          esc(a.user_id ? name(a.user_id) : '—') +
          '<div class="actions">' + deleteButton + '</div>' +
        '</td>' +
        '<td data-label="Action"><span class="badge">' +
          esc(a.action) + '</span></td>' +
        '<td data-label="Entity">' + esc(a.entity) +
          ' <code>' + esc(a.entity_id || '') + '</code></td>' +
        '<td data-label="Details">' + esc(a.details) + '</td>' +
        '</tr>';
    }).join('') +

    '</tbody></table></div>' +
    pager('/activity', p, pg.page, pg.pages) +
    '</div>';
};
  // ---------- actions ("transactions": validate everything, then apply all changes together or none)
  function plantedFrom(bid, except) { return S.plantings.filter(function (p) { return p.batch_id === bid && p.planting_id !== except; }).reduce(function (a, p) { return a + p.quantity; }, 0); }

// ---------- secure password hashing using PBKDF2
function bytesToHex(bytes) {
  return Array.from(bytes).map(function (b) {
    return b.toString(16).padStart(2, '0');
  }).join('');
}

function hexToBytes(hex) {
  var bytes = new Uint8Array(hex.length / 2);

  for (var i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }

  return bytes;
}

async function hashPassword(password, existingSalt) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('Secure password hashing is unavailable.');
  }

  var salt;

  if (existingSalt) {
    salt = hexToBytes(existingSalt);
  } else {
    salt = window.crypto.getRandomValues(new Uint8Array(16));
  }

  var key = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  var result = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: 310000,
      hash: 'SHA-256'
    },
    key,
    256
  );

  return {
    salt: bytesToHex(salt),
    hash: bytesToHex(new Uint8Array(result))
  };
}

async function verifyPassword(password, savedHash, savedSalt) {
  var result = await hashPassword(password, savedSalt);
  return result.hash === savedHash;
}

  var actions = {
  
login: async function (f) {
      var identifier = (f.identifier || '').trim();
      if (!identifier || !f.password) {
        flash('error', 'Enter your username or e-mail and password.');
        return '/login';
      }

      try {
        var response = await fetch('https://tpms-zvee.onrender.com/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: identifier, password: f.password })
        });
        var result = await response.json();

        if (!response.ok || !result.success || !result.user) {
          flash('error', result.message || 'Incorrect username/e-mail or password.');
          return '/login';
        }

       setServerUser(result.user);
session = result.user.user_id;

try {
    sessionStorage.setItem('tpms_user', session);
} catch (e) {}

await loadSharedData();

flash('success', 'Welcome back, ' + result.user.full_name + '!');
return '/dashboard';
      } catch (e) {
        flash('error', 'Could not reach the TPMS server. Check that Apache and MySQL are running.');
        return '/login';
      }
    },

   register: async function (f) {
    var fullName = (f.full_name || '').trim();
    var username = (f.username || '').trim();
    var email = (f.email || '').trim().toLowerCase();

    if (!fullName || !/^[A-Za-z0-9_.-]{3,30}$/.test(username) ||
        !/^\S+@\S+\.\S+$/.test(email)) {
        flash('error', 'Enter your full name, a valid username, and a valid e-mail.');
        return '/register';
    }

    if (!f.password || f.password.length < 8 || f.password !== f.password2) {
        flash('error', 'Password must be at least 8 characters and match the confirmation.');
        return '/register';
    }

    try {
        var response = await fetch('https://tpms-zvee.onrender.com/api/auth/register', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                full_name: fullName,
                username: username,
                email: email,
                password: f.password
            })
        });

        var result = await response.json();

        if (!response.ok || !result.success || !result.user) {
            flash('error', result.message || 'Account creation failed.');
            return '/register';
        }

        setServerUser(result.user);
        session = result.user.user_id;

        try {
            sessionStorage.setItem('tpms_user', session);
        } catch (e) {}

        flash('success', 'Your volunteer account was created successfully!');
        return '/dashboard';

    } catch (e) {
        console.error('Registration error:', e);
        flash('error', 'Could not reach the TPMS server.');
        return '/register';
    }
},
    


plantingRequest: async function (f) {
    var quantity = parseInt(f.seedling_quantity, 10);

  
console.log('Planting request form values:', f);
console.log('Parsed quantity:', quantity);
console.log('Today:', today());

if (
    !f.site_id ||
    !f.species_id ||
    !f.requested_date ||
    f.requested_date < today() ||
    !f.requested_time ||
    !Number.isInteger(quantity) ||
    quantity < 1
) {
    console.log('Validation failed:', {
        site_id: f.site_id,
        species_id: f.species_id,
        requested_date: f.requested_date,
        requested_time: f.requested_time,
        quantity: quantity
    });

    flash('error', 'Please complete all required fields correctly.');
    return null;
}

    try {
        var response = await fetch(
            'https://tpms-zvee.onrender.com/api/planting-requests',
            {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    site_id: f.site_id,
                    species_id: f.species_id,
                    requested_date: f.requested_date,
                    requested_time: f.requested_time,
                    seedling_quantity: quantity,
                    message: f.message || ''
                })
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || 'Failed to submit planting request.'
            );
        }

        flash('success', 'Your planting request was submitted successfully!');
        return '/my-requests';

    } catch (error) {
        console.error('Planting request error:', error);
        flash('error', error.message || 'Unable to submit your request.');
        return null;
    }
},


planting: async function (f) {
    var qty = parseInt(f.quantity, 10);

    if (
        !(qty > 0) ||
        !f.site_id ||
        !f.planting_date ||
        f.planting_date > today()
    ) {
        flash('error', 'Please complete all required fields with valid values.');
        return null;
    }

    try {
        // EDIT an existing planting record.
        var isEditing = !!f.id;

        var url = isEditing
  ? 'https://tpms-zvee.onrender.com/api/plantings/' + encodeURIComponent(f.id)
  : 'https://tpms-zvee.onrender.com/api/plantings';

        var payload = isEditing
            ? {
                site_id: f.site_id,
                quantity: qty,
                planting_date: f.planting_date,
                notes: f.notes || ''
            }
            : {
                batch_id: f.batch_id,
                site_id: f.site_id,
                quantity: qty,
                planting_date: f.planting_date,
                notes: f.notes || ''
            };

        var response = await fetch(url, {
            method: isEditing ? 'PUT' : 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Failed to save planting.');
        }

        // Reload planting records and seedling stock from MySQL.
        await loadSharedData();

        flash(
            'success',
            result.message || (
                isEditing
                    ? 'Planting successfully updated!'
                    : 'Planting successfully saved!'
            )
        );

        return '/plantings';

    } catch (error) {
        console.error('Planting save error:', error);
        flash('error', error.message || 'Unable to save planting.');
        return null;
    }
},


monitoring: async function (f) {
    var alive = parseInt(f.trees_alive, 10);
    var h = parseFloat(f.avg_height_cm);

    var pl = null;

for (var i = 0; i < S.plantings.length; i++) {
    if (
        String(S.plantings[i].planting_id) ===
        String(f.planting_id)
    ) {
        pl = S.plantings[i];
        break;
    }
}

    // Validate the form.
    if (
        !pl ||
        !Number.isInteger(alive) ||
        alive < 0 ||
        !Number.isFinite(h) ||
        h < 0 ||
        !f.monitor_date ||
        f.monitor_date > today() ||
        !['Excellent', 'Good', 'Fair', 'Poor'].includes(f.health_status)
    ) {
        flash('error', 'Please complete all fields with valid values.');
        return null;
    }

    // Check monitoring date.
  if (f.monitor_date < String(pl.planting_date).slice(0, 10)) {
        flash('error', 'Visit date cannot be before the planting date.');
        return null;
    }

    // Check trees alive.
    if (alive > Number(pl.quantity)) {
        flash(
            'error',
            'Trees alive cannot exceed trees planted (' + pl.quantity + ').'
        );
        return null;
    }

    // Editing is not connected yet.
    if (f.id) {
        flash('error', 'Editing monitoring records is not available yet.');
        return '/monitoring';
    }

    try {
        var response = await fetch(
            'http://localhost:3000/api/monitoring',
            {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    planting_id: String(pl.planting_id),
                    monitor_date: f.monitor_date,
                    trees_alive: alive,
                    avg_height_cm: h,
                    health_status: f.health_status,
                    remarks: f.remarks || ''
                })
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || 'Failed to save monitoring record.'
            );
        }

        // Reload monitoring records from MySQL.
        await loadSharedData();

        flash(
            'success',
            result.message || 'Monitoring record successfully saved!'
        );

        return '/monitoring';

    } catch (error) {
        console.error('Monitoring save error:', error);
        flash('error', error.message || 'Unable to save monitoring record.');
        return null;
    }
},
  
   
site: async function (f) {
    if (!isManager()) return '/sites';

    var area = parseFloat(f.area_hectares);

    if (!f.site_name.trim() || !(area > 0)) {
        flash('error', 'Enter a site name and a positive area.');
        return null;
    }

    if (S.sites.some(function (s) {
        return s.site_name.toLowerCase() === f.site_name.trim().toLowerCase()
            && s.site_id !== f.id;
    })) {
        flash('error', 'A site with that name already exists.');
        return null;
    }

    var existingSite = f.id
        ? by(S.sites, 'site_id', f.id)
        : null;

    try {
        var response = await fetch(
            existingSite
    ? 'https://tpms-zvee.onrender.com/api/sites/' + encodeURIComponent(f.id)
    : 'https://tpms-zvee.onrender.com/api/sites',
            {
                method: existingSite ? 'PUT' : 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    site_name: f.site_name.trim(),
                    municipality: f.municipality || null,
                    site_type: f.site_type || null,
                    area_hectares: area,
                    latitude: null,
                    longitude: null,
                    status: f.status
                })
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || 'Could not save planting site.'
            );
        }

        await loadSharedData();

        if (existingSite) {
            audit('UPDATE', 'site', f.id);
            flash('success', 'Planting site successfully updated!');
        } else {
            audit('CREATE', 'site', result.site.site_id);
            flash('success', 'Planting site ' + result.site.site_id + ' successfully added!');
        }

        save();

        return '/sites';

    } catch (error) {
        console.error('Site database error:', error);

        flash('error', error.message || 'Failed to save planting site.');

        return null;
    }
},

  

species: async function (f) {
    if (!isManager()) return '/species';

    if (!f.common_name.trim() || !f.scientific_name.trim()) {
        flash('error', 'Names are required.');
        return null;
    }

    if (S.species.some(function (s) {
        return s.scientific_name.toLowerCase() === f.scientific_name.trim().toLowerCase()
            && s.species_id !== f.id;
    })) {
        flash('error', 'That scientific name already exists.');
        return null;
    }

    var siteIds = Array.isArray(f.site_ids)
        ? f.site_ids
        : (f.site_ids ? [f.site_ids] : []);

    siteIds = siteIds.filter(function (id, index, all) {
        return all.indexOf(id) === index &&
            !!by(S.sites, 'site_id', id);
    });

    var existingSpecies = f.id
        ? by(S.species, 'species_id', f.id)
        : null;

    var speciesId = f.id || nextId('SPC', S.species, 'species_id');

    var speciesData = {
        common_name: f.common_name.trim(),
        scientific_name: f.scientific_name.trim(),
        category: f.category || null,
        growth_rate: f.growth_rate || null,
        maturity_years: f.maturity_years === ''
            ? null : parseInt(f.maturity_years, 10),
        description: existingSpecies ? existingSpecies.description : null,
        site_ids: siteIds
    };

    try {
        var response = await fetch(
            existingSpecies
    ? 'https://tpms-zvee.onrender.com/api/species/' + encodeURIComponent(speciesId)
    : 'https://tpms-zvee.onrender.com/api/species',
            {
                method: existingSpecies ? 'PUT' : 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(
                    existingSpecies
                        ? speciesData
                        : Object.assign({ species_id: speciesId }, speciesData)
                )
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Species database operation failed.');
        }

        await loadSharedData();

        if (existingSpecies) {
            audit('UPDATE', 'species', speciesId,
                'Updated species details and planting locations');
            flash('success', 'Species and planting locations updated.');
        } else {
            audit('CREATE', 'species', speciesId,
                'Created species with planting locations');
            flash('success', 'Species ' + speciesId + ' added.');
        }

        save();
        return '/species';

    } catch (error) {
        console.error('Species save error:', error);
        flash('error', error.message || 'Could not save species to the database.');
        return null;
    }
},




batch: async function (f) {
    if (!isManager()) return '/batches';

    var q = parseInt(f.quantity_total, 10);
    var isEditing = !!f.id;

    if (
        !f.species_id ||
        !f.source_nursery.trim() ||
        !(q > 0) ||
        !f.date_received
    ) {
        flash('error', 'Complete all fields.');
        return null;
    }

    try {
        var url = isEditing
    ? 'https://tpms-zvee.onrender.com/api/batches/' + encodeURIComponent(f.id)
    : 'https://tpms-zvee.onrender.com/api/batches';

        var response = await fetch(url, {
            method: isEditing ? 'PUT' : 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                species_id: f.species_id,
                source_nursery: f.source_nursery.trim(),
                date_received: f.date_received,
                quantity_total: q
            })
        });

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Failed to save batch.');
        }

        await loadSharedData();

        flash(
            'success',
            isEditing
                ? 'Batch ' + f.id + ' updated successfully!'
                : 'Batch ' + result.batch.batch_id + ' added.'
        );

        return '/batches';

    } catch (error) {
        console.error('Save batch error:', error);
        flash('error', error.message || 'Failed to save batch.');
        return null;
    }
},


  };
 

async function remove(kind, id) {
    var u = user(), msg = null;

    // User deletion remains unchanged.
    if (kind === 'user') {
        if (role() !== 'admin') return;

        var target = by(S.users, 'user_id', id);

        if (!target) {
            flash('error', 'Account not found.');
            return;
        }

        if (target.user_id === u.user_id) {
            flash('error', 'You cannot delete your own administrator account.');
            return;
        }

        audit(
            'DELETE_ACCOUNT',
            'user',
            target.user_id,
            'Deleted account: ' + target.full_name + ' (' + target.email + ')'
        );

        S.users = S.users.filter(function (x) {
            return x.user_id !== target.user_id;
        });

        msg = 'Account of ' + target.full_name + ' permanently deleted.';
    }

    // All shared records are deleted directly from MySQL.
    else {
        if (!isManager()) return;

        var endpoints = {
            planting: '/api/plantings/',
            monitoring: '/api/monitoring/',
            site: '/api/sites/',
            species: '/api/species/',
            batch: '/api/batches/'
        };

        if (!endpoints[kind]) return;

        try {
            var response = await fetch(
    'https://tpms-zvee.onrender.com' +
    endpoints[kind] +
    encodeURIComponent(id),
                {
                    method: 'DELETE',
                    credentials: 'include'
                }
            );

            var result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(
                    result.message || 'Failed to delete record.'
                );
            }

            // Reload shared records from MySQL.
            await loadSharedData();

            flash('success', result.message || 'Record successfully deleted.');
            return;

        } catch (error) {
            console.error('Delete error:', error);
            flash('error', error.message || 'Unable to delete record.');
            return;
        }
    }

    if (msg) {
        audit('DELETE', kind, id);
        save();
        flash('success', msg);
    }
}



  // ---------- router
  function render() {
    var P = parse(), r = P.route;
    if (r === '/logout') {
      fetch('http://localhost:3000/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(function () {});
      session = null;
      try { sessionStorage.removeItem('tpms_user'); } catch (e) {}
      flash('success', 'You have been logged out.');
      location.hash = '#/';
      return;
    }
    if (r === '/reset') { try { localStorage.removeItem(KEY); } catch (e) {} S = JSON.parse(JSON.stringify(window.TPMS_DATA)); flash('success', 'Demo data reset.'); location.hash = '#/' + (session ? 'dashboard' : ''); return; }
    var publicPages = { '/': 1, '/login': 1, '/register': 1 };
    if (!pages[r]) r = '/';
    if (!publicPages[r] && !user()) { flash('error', 'Please log in first.'); location.hash = '#/login'; return; }
    if ((r === '/login' || r === '/register') && user()) { location.hash = '#/dashboard'; return; }
    document.title = 'TPMS | ' + (r === '/' ? 'Home' : r.slice(1)) + ' (TPMS)';
    app.innerHTML = layout(r, pages[r](P));
    window.scrollTo(0, 0);
    var h = location.hash.split('#')[2]; if (h) { var el = document.getElementById(h); if (el) el.scrollIntoView(); }
    initUi();
  }
  function initUi() {

    // Load the logged-in user's planting requests.
    if (location.hash.indexOf('#/my-requests') === 0) {
        fetch('https://tpms-zvee.onrender.com/api/planting-requests/my', {
            credentials: 'include'
        })
        .then(function (response) {
            return response.json();
        })
        .then(function (result) {
            var box = document.getElementById('my-requests-list');

            if (!box) return;

            if (!result.success) {
                box.innerHTML = '<p class="empty">Could not load your requests.</p>';
                return;
            }

            if (!result.requests || !result.requests.length) {
                box.innerHTML = '<p class="empty">You have not submitted any planting requests yet.</p>';
                return;
            }

     box.innerHTML = '<div class="tablewrap"><table class="stack">' +
        '<thead><tr>' +
        '<th>Site</th>' +
        '<th>Date</th>' +
        '<th>Time</th>' +
        '<th>Seedlings</th>' +
        '<th>Status</th>' +
        '<th>Action</th>' +
        '</tr></thead><tbody>' +

                result.requests.map(function (r) {
                    return '<tr>' +
                        '<td data-label="Site">' + esc(r.site_name) + '</td>' +
                        '<td data-label="Date">' + esc(String(r.requested_date).slice(0, 10)) + '</td>' +
                        '<td data-label="Time">' + esc(r.requested_time) + '</td>' +
                        '<td data-label="Seedlings">' + num(r.seedling_quantity) + '</td>' +
                        '<td data-label="Status">' + badge(r.status) + '</td>' +

                            '<td data-label="Action">' +
            (r.status === 'arrived_at_site'
                ? '<button class="btn" type="button" data-start-request="' +
                esc(r.request_id) + '">Start Planting</button>'
                : r.status === 'planting_ongoing'
                    ? '<button class="btn" type="button" data-finish-request="' +
                    esc(r.request_id) + '">Finish Planting</button>'
                    : '-') +
        '</td>' +

                                
                        '</tr>';
                }).join('') +

                '</tbody></table></div>';
        })
        .catch(function (error) {
            console.error('Load planting requests error:', error);
            var box = document.getElementById('my-requests-list');
            if (box) box.innerHTML = '<p class="empty">Unable to connect to the server.</p>';
        });
    }

// Load all planting requests for administrators.
if (location.hash.indexOf('#/planting-requests') === 0) {
    fetch('https://tpms-zvee.onrender.com/api/admin/planting-requests', {
        credentials: 'include'
    })
    .then(function (response) {
        return response.json();
    })
    .then(function (result) {
        var box = document.getElementById('admin-planting-requests-list');

        if (!box) return;

        if (!result.success) {
            box.innerHTML = '<p class="empty">Could not load planting requests.</p>';
            return;
        }

        if (!result.requests || !result.requests.length) {
            box.innerHTML = '<p class="empty">No planting requests have been submitted.</p>';
            return;
        }

        box.innerHTML = '<div class="tablewrap"><table class="stack">' +
            '<thead><tr>' +
            '<th>Requester</th>' +
            '<th>Site</th>' +
            '<th>Seedling</th>' +
            '<th>Date</th>' +
            '<th>Time</th>' +
            '<th>Quantity</th>' +
            '<th>Status</th>' +
            '<th>Action</th>' +
            '</tr></thead><tbody>' +

            result.requests.map(function (r) {
                return '<tr>' +
                    '<td data-label="Requester">' + esc(r.full_name || 'Unknown') + '</td>' +
                    '<td data-label="Site">' + esc(r.site_name || '') + '</td>' +
                    '<td data-label="Seedling">' + esc(r.seedling_name || r.species_id || '') + '</td>' +
                    '<td data-label="Date">' + esc(String(r.requested_date).slice(0, 10)) + '</td>' +
                    '<td data-label="Time">' + esc(r.requested_time) + '</td>' +
                    '<td data-label="Quantity">' + num(r.seedling_quantity) + '</td>' +

'<td data-label="Started At">' +
    (r.started_at ? esc(String(r.started_at)) : '-') +
'</td>' +

'<td data-label="Finished At">' +
    (r.finished_at ? esc(String(r.finished_at)) : '-') +
'</td>' +
                    
'<td data-label="Status">' + badge(r.status) + '</td>' +


'<td data-label="Action">' +
    (r.status === 'pending'
        ? '<button class="btn small" type="button" data-request-action="approved" data-request-id="' +
          esc(r.request_id) + '">Approve</button> ' +
          '<button class="btn small danger" type="button" data-request-action="rejected" data-request-id="' +
          esc(r.request_id) + '">Reject</button>'

        : ['approved', 'in_warehouse', 'shipping', 'arrived_at_site'].includes(r.status)
            ? '<select class="form-control" data-request-status="' +
              esc(r.request_id) + '">' +
                '<option value="approved" ' + (r.status === 'approved' ? 'selected' : '') + '>Approved</option>' +
                '<option value="in_warehouse" ' + (r.status === 'in_warehouse' ? 'selected' : '') + '>In Warehouse</option>' +
                '<option value="shipping" ' + (r.status === 'shipping' ? 'selected' : '') + '>In Shipment</option>' +
                '<option value="arrived_at_site" ' + (r.status === 'arrived_at_site' ? 'selected' : '') + '>Arrived at Site</option>' +
            '</select>'

            : r.status === 'awaiting_verification'
                ? '<button class="btn small" type="button" data-verify-request="' +
                  esc(r.request_id) + '">Verify & Complete</button>'

                : '-'
    ) +
'</td>' +


                    '</tr>';
            }).join('') +

            '</tbody></table></div>';
    })
    .catch(function (error) {
        console.error('Admin planting requests error:', error);
        var box = document.getElementById('admin-planting-requests-list');
        if (box) {
            box.innerHTML = '<p class="empty">Unable to connect to the server.</p>';
        }
    });
}

    // Load the logged-in user's planting history.
if (location.hash.indexOf('#/planting-history') === 0) {
    fetch('https://tpms-zvee.onrender.com/api/planting-requests/history', {
        credentials: 'include'
    })
    .then(function (response) {
        return response.json();
    })
    .then(function (result) {
        var box = document.getElementById('my-planting-history-list');

        if (!box) return;

        if (!result.success) {
            box.innerHTML = '<p class="empty">Could not load your planting history.</p>';
            return;
        }

        if (!result.history || !result.history.length) {
            box.innerHTML = '<p class="empty">You have no planting history yet.</p>';
            return;
        }

        box.innerHTML = '<div class="tablewrap"><table class="stack">' +
            '<thead><tr>' +
            '<th>Tree Species</th>' +
            '<th>Planting Site</th>' +
            '<th>Quantity</th>' +
            '<th>Date Started</th>' +
            '<th>Time Started</th>' +
            '<th>Date Finished</th>' +
            '<th>Time Finished</th>' +
            '<th>Status</th>' +
            '</tr></thead><tbody>' +

            result.history.map(function (r) {
                var started = r.started_at ? new Date(r.started_at) : null;
                var finished = r.finished_at ? new Date(r.finished_at) : null;

                return '<tr>' +
                    '<td data-label="Tree Species">' + esc(r.species_name || '') + '</td>' +
                    '<td data-label="Planting Site">' + esc(r.site_name || '') + '</td>' +
                    '<td data-label="Quantity">' + num(r.seedling_quantity) + '</td>' +
                    '<td data-label="Date Started">' + (started ? started.toLocaleDateString() : '-') + '</td>' +
                    '<td data-label="Time Started">' + (started ? started.toLocaleTimeString() : '-') + '</td>' +
                    '<td data-label="Date Finished">' + (finished ? finished.toLocaleDateString() : '-') + '</td>' +
                    '<td data-label="Time Finished">' + (finished ? finished.toLocaleTimeString() : '-') + '</td>' +
                    '<td data-label="Status">' + badge(r.status) + '</td>' +
                    '</tr>';
            }).join('') +

            '</tbody></table></div>';
    })
    .catch(function (error) {
        console.error('Planting history error:', error);

        var box = document.getElementById('my-planting-history-list');

        if (box) {
            box.innerHTML = '<p class="empty">Unable to connect to the server.</p>';
        }
    });
}
    var tg = app.querySelector('.navtoggle'), nav = document.getElementById('mainnav');
    if (tg) tg.onclick = function () { var o = nav.classList.toggle('open'); tg.setAttribute('aria-expanded', o ? 'true' : 'false'); };
    var batch = document.getElementById('batch_id'), qty = document.getElementById('quantity'), hint = document.getElementById('stockhint');
    if (batch && qty && hint) { var upd = function () { var o = batch.options[batch.selectedIndex], a = o ? parseInt(o.getAttribute('data-avail') || '0', 10) : 0; qty.max = a || ''; var n = parseInt(qty.value || '0', 10); hint.textContent = o && o.value ? 'Available in this batch: ' + a.toLocaleString() + (n > a ? ' — quantity exceeds stock!' : '') : ''; }; batch.onchange = upd; qty.oninput = upd; }
 
app.querySelectorAll('input[data-strength]').forEach(function (inp) {
  // Create password strength container
  var wrap = document.createElement('div');
  wrap.className = 'password-strength';
  wrap.style.marginTop = '7px';

  // Create progress bar
  var bar = document.createElement('div');
  bar.style.height = '9px';
  bar.style.background = '#e5e7eb';
  bar.style.borderRadius = '99px';
  bar.style.overflow = 'hidden';

  var fill = document.createElement('div');
  fill.style.height = '100%';
  fill.style.width = '0%';
  fill.style.borderRadius = '99px';
  fill.style.transition = 'all 0.3s ease';

  bar.appendChild(fill);

  // Create strength message
  var label = document.createElement('small');
  label.className = 'password-strength-label hint';
  label.setAttribute('aria-live', 'polite');
  label.style.display = 'block';
  label.style.marginTop = '6px';

  wrap.appendChild(bar);
  wrap.appendChild(label);

  inp.insertAdjacentElement('afterend', wrap);

  function updateStrength() {
    var password = inp.value;

    var hasUppercase = /[A-Z]/.test(password);
    var hasLowercase = /[a-z]/.test(password);
    var hasNumber = /[0-9]/.test(password);
    var hasSpecial = /[^A-Za-z0-9]/.test(password);

    var categories = 0;

    if (hasUppercase) categories++;
    if (hasLowercase) categories++;
    if (hasNumber) categories++;
    if (hasSpecial) categories++;

    var width = '0%';
    var color = '#e5e7eb';
    var message = 'Not entered';

    if (password.length === 0) {
      message = 'Not entered';

    } else if (password.length < 8) {
      width = '25%';
      color = '#dc3545';
      message = 'Weak — at least 8 characters required';

    } else if (password.length >= 16 && categories >= 3) {
      width = '100%';
      color = '#198754';
      message = 'Very Strong — excellent password!';

    } else if (password.length >= 12 && categories >= 3) {
      width = '90%';
      color = '#198754';
      message = 'Strong — good password!';

    } else if (password.length >= 8 && categories >= 2) {
      width = '70%';
      color = '#198754';
      message = 'Good — password meets the minimum requirement';

    } else if (password.length >= 8) {
      width = '45%';
      color = '#d99a00';
      message = 'Fair — add uppercase, numbers, or symbols';
    }

    fill.style.width = width;
    fill.style.backgroundColor = color;

    label.textContent = 'Password strength: ' + message;
    label.style.color = color;
  }

  inp.addEventListener('input', updateStrength);

  updateStrength();
});

  }
  document.addEventListener('submit',async function (e) {
    var form = e.target; if (!form.getAttribute || !form.getAttribute('data-form')) return;
    e.preventDefault();
    var kind = form.getAttribute('data-form'), f = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || (el.type === 'checkbox' && !el.checked)) return;
      if (el.tagName === 'SELECT' && el.multiple) {
        f[el.name] = Array.prototype.filter.call(el.options, function (o) { return o.selected; }).map(function (o) { return o.value; });
      } else f[el.name] = el.value;
    });
    if (kind === 'filter') { var p = {}; Object.keys(f).forEach(function (k) { if (f[k] !== '') p[k] = f[k]; }); location.hash = link(form.getAttribute('data-route'), p); return; }
    var next = await actions[kind](f); if (next === null) { render(); return; } if (location.hash === '#' + next) render(); else location.hash = '#' + next;
  });

document.addEventListener('input', function (e) {
    var input = e.target;

    if (!input.matches('input[name="q"]')) return;

    var form = input.closest('form[data-route="/sites"]');
    if (!form) return;

    var query = input.value.toLowerCase().trim();
    var box = document.getElementById('site-suggestions');

    if (!box) return;

    if (!query) {
        box.innerHTML = '';
        return;
    }

    var matches = S.sites.filter(function (s) {
        return [
            s.site_id,
            s.site_name,
            s.municipality,
            s.site_type
        ].some(function (value) {
            return String(value || '').toLowerCase().includes(query);
        });
    }).slice(0, 6);

    if (!matches.length) {
        box.innerHTML = '<div class="hint">No matching planting sites found.</div>';
        return;
    }

    box.innerHTML = matches.map(function (s) {
        return '<a href="' + link('/sites', { q: s.site_name }) +
            '" style="display:block;padding:10px;border-bottom:1px solid var(--border)">' +
            '<strong>' + esc(s.site_name) + '</strong><br>' +
            '<small class="hint">' + esc(s.municipality) +
            ' · ' + esc(s.site_type) +
            ' · ' + esc(s.status) + '</small></a>';
    }).join('');
});

document.addEventListener('click', async function (e) {
   var t = e.target.closest ? e.target.closest('[data-del],[data-toggle],[data-reconcile],[data-finish-request],[data-start-request],[data-request-action],a[data-confirm]') : null;
    if (!t) return;
    // Start planting.
if (t.hasAttribute('data-start-request')) {
    e.preventDefault();

    var requestId = t.getAttribute('data-start-request');

    if (!window.confirm(
    'Are you sure you want to start planting?\n\n' +
    'The system will automatically record the date and time you started.'
)) {
        return;
    }

    t.disabled = true;
    t.textContent = 'Starting...';

    try {
        var response = await fetch(
            'https://tpms-zvee.onrender.com/api/planting-requests/' +
            encodeURIComponent(requestId) + '/start',
            {
                method: 'PATCH',
                credentials: 'include'
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Unable to start planting.');
        }

        flash('success', 'Planting started successfully!');
        render();

    } catch (error) {
        console.error('Start planting error:', error);
        flash('error', error.message || 'Unable to start planting.');

        t.disabled = false;
        t.textContent = 'Start Planting';
    }

    return;
}
   // Approve or reject a planting request.
if (t.hasAttribute('data-request-action')) {
    e.preventDefault();

    var requestId = t.getAttribute('data-request-id');
    var newStatus = t.getAttribute('data-request-action');

    var actionName = newStatus === 'approved' ? 'approve' : 'reject';

    if (!window.confirm('Are you sure you want to ' + actionName + ' this planting request?')) {
        return;
    }

    t.disabled = true;
    t.textContent = 'Processing...';

    try {
        var response = await fetch(
            'https://tpms-zvee.onrender.com/api/admin/planting-requests/' +
            encodeURIComponent(requestId) + '/status',
            {
                method: 'PATCH',
                credentials: 'include',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    status: newStatus
                })
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Unable to update request.');
        }

        flash(
            'success',
            newStatus === 'approved'
                ? 'Planting request approved successfully!'
                : 'Planting request rejected successfully!'
        );

        render();

    } catch (error) {
        console.error('Request approval error:', error);

        flash('error', error.message || 'Unable to update planting request.');

        t.disabled = false;
        t.textContent = newStatus === 'approved' ? 'Approve' : 'Reject';
    }

    return;
}

// ADMIN VERIFIES PLANTING
if (t.hasAttribute('data-verify-request')) {
    e.preventDefault();

    var requestId = t.getAttribute('data-verify-request');

    if (!window.confirm(
        'Are you sure you want to verify and complete this planting request?'
    )) {
        return;
    }

    t.disabled = true;
    t.textContent = 'Verifying...';

    try {
        var response = await fetch(
            'https://tpms-zvee.onrender.com/api/admin/planting-requests/' +
            encodeURIComponent(requestId) + '/verify',
            {
                method: 'PATCH',
                credentials: 'include'
            }
        );

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Unable to verify planting.');
        }

        flash('success', 'Planting successfully verified and completed!');
        render();

    } catch (error) {
        console.error('Planting verification error:', error);

        flash('error', error.message || 'Unable to verify planting.');

        t.disabled = false;
        t.textContent = 'Verify & Complete';
    }

    return;
}

    if (t.hasAttribute('data-finish-request')) {
    e.preventDefault();

    var requestId = t.getAttribute('data-finish-request');

    if (!window.confirm(
    'Have you finished planting all the requested seedlings?\n\n' +
    'Your planting record will be submitted to the administrator for verification.'
)) {
        return;
    }

    t.disabled = true;
    t.textContent = 'Submitting...';

    try {
        var response = await fetch('https://tpms-zvee.onrender.com/api/plantings', {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                request_id: requestId
            })
        });

        var result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Could not finish planting.');
        }

        flash('success', 'Planting submitted for admin verification.');
        render();

    } catch (error) {
        console.error('Finish planting error:', error);
        flash('error', error.message || 'Unable to submit planting.');
        t.disabled = false;
        t.textContent = 'Finish Planting';
    }

    return;
}
    var c = t.getAttribute('data-confirm'); if (c && !window.confirm(c)) { e.preventDefault(); return; }
    if (t.hasAttribute('data-del')) {
    e.preventDefault();
    await remove(t.getAttribute('data-del'), t.getAttribute('data-id'));
    render();
}
    else if (t.hasAttribute('data-toggle')) { var u = by(S.users, 'user_id', t.getAttribute('data-toggle')); if (u) { u.status = u.status === 'active' ? 'inactive' : 'active'; audit('UPDATE', 'user', u.user_id, 'Status ' + u.status); save(); flash('success', 'Account ' + (u.status === 'active' ? 'activated' : 'deactivated') + '.'); } render(); }
    else if (t.hasAttribute('data-reconcile')) { var n = 0; S.batches.forEach(function (b) { var av = Math.max(0, b.quantity_total - plantedFrom(b.batch_id)); if (av !== b.quantity_available) { b.quantity_available = av; n++; } }); audit('RECONCILE', 'batch', null, n + ' batches corrected'); save(); flash('success', 'Stock reconciled (' + n + ' batch row' + (n === 1 ? '' : 's') + ' corrected).'); render(); }
  });
 document.addEventListener('change', async function (e) {

    // Admin updates planting request delivery status.
    var requestId = e.target.getAttribute &&
        e.target.getAttribute('data-request-status');

    if (requestId && role() === 'admin') {

        var newStatus = e.target.value;

        if (!window.confirm(
            'Are you sure you want to update the delivery status to ' +
            newStatus.replace(/_/g, ' ') + '?'
        )) {
            render();
            return;
        }

        e.target.disabled = true;

        try {
            var response = await fetch(
                'https://tpms-zvee.onrender.com/api/admin/planting-requests/' +
                encodeURIComponent(requestId) + '/status',
                {
                    method: 'PATCH',
                    credentials: 'include',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        status: newStatus
                    })
                }
            );

            var result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(result.message || 'Unable to update delivery status.');
            }

            flash('success', 'Delivery status updated successfully!');
            render();

        } catch (error) {
            console.error('Delivery status error:', error);
            flash('error', error.message || 'Unable to update delivery status.');
            render();
        }

        return;
    }

    // Existing user-role update.
    var id = e.target.getAttribute &&
        e.target.getAttribute('data-userrole');

    if (!id || role() !== 'admin') return;

    var u = by(S.users, 'user_id', id);

    if (u && u.user_id !== user().user_id) {
        u.role = e.target.value;
        audit('UPDATE', 'user', id, 'Role ' + u.role);
        save();
        flash('success', 'Role updated to ' + u.role + '.');
        render();
    }

});
  window.addEventListener('hashchange', render);

  // Ask PHP whether this browser still has a valid server-side login session.
  fetch('https://tpms-zvee.onrender.com/api/auth/me', { credentials: 'include' })
    .then(function (response) { return response.json(); })
    .then(async function (result) {
      if (result && result.success && result.user) {
        setServerUser(result.user);
        session = result.user.user_id;
        try { sessionStorage.setItem('tpms_user', session); } catch (e) {}
        await loadSharedData();
      } else {
        session = null;
        try { sessionStorage.removeItem('tpms_user'); } catch (e) {}

      }
      render();
    })
    .catch(function () {
      // Keep the public pages usable if the API is temporarily unavailable.
      session = null;
      render();
    });
})();

