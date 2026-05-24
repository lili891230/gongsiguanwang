export default {
  async fetch(request, env) {
    try { return await router(request, env); }
    catch (e) { return new Response("Error: " + (e.message || e), { status: 500 }); }
  }
};

const DEF_PWD = "admin";
const SESS_TTL = 86400;

function html(body, s) { return new Response(body, { status: s || 200, headers: { "Content-Type": "text/html;charset=UTF-8" } }); }
function json(d, s) { return new Response(JSON.stringify(d), { status: s || 200, headers: { "Content-Type": "application/json" } }); }
function redirect(u) { return new Response("", { status: 302, headers: { Location: u } }); }
function uid() { return crypto.randomUUID().replace(/-/g, "").slice(0, 10); }
async function hashPwd(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s + "_corp2024salt"));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function esc(s) { return s ? String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") : ""; }
function getCookies(r) {
  const h = r.headers.get("Cookie") || "", o = {};
  h.split(";").forEach(c => { const [k, ...v] = c.trim().split("="); if (k) o[k] = v.join("="); });
  return o;
}
async function isAuth(r, env) { const c = getCookies(r); return c.sid && (await env.KV.get("sess:" + c.sid)) === "1"; }
function fmtDate(d) { if (!d) return ""; const dt = new Date(d); return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0"); }

async function getCfg(env) {
  let cfg = await env.KV.get("cfg", "json");
  if (!cfg) {
    cfg = {title:"智慧科技集团",desc:"以创新科技驱动数字化未来",heroTitle:"创新科技 · 智领未来",heroSub:"以前沿技术为企业数字化转型赋能，打造面向未来的智能化解决方案",logo:"",favicon:"",email:"contact@smarttech.com",phone:"+86 400-888-8888",addr:"北京市朝阳区中关村科技园区A座",aboutText:"我们是一家专注于人工智能、云计算、大数据领域的高新技术企业。成立十余年来，始终坚持技术创新驱动发展，已累计服务超过500家企业客户，涵盖金融、医疗、教育、制造等多个行业领域。",aboutImg:"",pwdHash:await hashPwd(DEF_PWD)};
    await env.KV.put("cfg", JSON.stringify(cfg));
    const svcs = [{icon:"fa-brain",title:"人工智能",desc:"基于深度学习的AI解决方案，赋能企业智能化升级"},{icon:"fa-cloud",title:"云计算服务",desc:"弹性可扩展的云端基础设施与平台服务"},{icon:"fa-chart-line",title:"大数据分析",desc:"海量数据采集处理与智能分析平台"},{icon:"fa-laptop-code",title:"数字化转型",desc:"全方位企业数字化转型咨询与实施服务"},{icon:"fa-shield-halved",title:"网络安全",desc:"企业级安全防护体系"},{icon:"fa-microchip",title:"物联网平台",desc:"端到端智能物联网解决方案"}];
    const ids = [];
    for (const s of svcs) { const id = uid(); ids.push(id); await env.KV.put("svc:" + id, JSON.stringify({...s, id})); }
    await env.KV.put("svc:list", JSON.stringify(ids));
    await env.KV.put("art:list", JSON.stringify([]));
    await env.KV.put("poll:list", JSON.stringify([]));
    await env.KV.put("msg:list", JSON.stringify([]));
  }
  return cfg;
}
async function getList(env, k) { return (await env.KV.get(k, "json")) || []; }
async function getItem(env, k) { return await env.KV.get(k, "json"); }
async function saveItem(env, k, v) { await env.KV.put(k, JSON.stringify(v)); }
async function delItem(env, fullKey, listKey) {
  await env.KV.delete(fullKey);
  const id = fullKey.split(":")[1];
  const list = await getList(env, listKey);
  await env.KV.put(listKey, JSON.stringify(list.filter(x => x !== id)));
}
async function addItem(env, prefix, listKey, data) {
  const id = uid(); data.id = id;
  await saveItem(env, prefix + id, data);
  const list = await getList(env, listKey); list.unshift(id);
  await env.KV.put(listKey, JSON.stringify(list));
  return id;
}

async function serveUpload(key, env) {
  const obj = await env.R2.get(key);
  if (!obj) return new Response("Not Found", { status: 404 });
  return new Response(obj.body, { headers: { "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": "public, max-age=31536000" } });
}
async function adminUpload(req, env) {
  const form = await req.formData(), file = form.get("file");
  if (!file) return json({ error: "No file" }, 400);
  const ext = file.name?.split(".").pop() || "png", key = uid() + "." + ext;
  await env.R2.put(key, file.stream(), { httpMetadata: { contentType: file.type || "image/png" } });
  return json({ url: "/uploads/" + key });
}
async function adminLogin(req, env) {
  const form = await req.formData(), pwd = form.get("password") || "", cfg = await getCfg(env);
  if ((await hashPwd(pwd)) !== cfg.pwdHash) return adminLoginPage("密码错误");
  const sid = crypto.randomUUID();
  await env.KV.put("sess:" + sid, "1", { expirationTtl: SESS_TTL });
  const r = redirect("/admin/dashboard");
  r.headers.append("Set-Cookie", "sid=" + sid + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + SESS_TTL);
  return r;
}
function adminLogout() {
  const r = redirect("/admin");
  r.headers.append("Set-Cookie", "sid=; Path=/; HttpOnly; Max-Age=0");
  return r;
}

async function router(req, env) {
  const url = new URL(req.url), p = url.pathname, m = req.method;
  if (p.startsWith("/uploads/")) return serveUpload(p.slice(9), env);
  if (p === "/api/vote" && m === "POST") return apiVote(req, env);
  if (p === "/api/contact" && m === "POST") return apiContact(req, env);
  if (p.startsWith("/admin")) {
    if (p === "/admin/login" && m === "POST") return adminLogin(req, env);
    if (p === "/admin" || p === "/admin/") { if (await isAuth(req, env)) return redirect("/admin/dashboard"); return adminLoginPage(); }
    if (!(await isAuth(req, env))) return redirect("/admin");
    if (p === "/admin/logout") return adminLogout();
    if (p === "/admin/dashboard") return adminDashboard(env);
    if (p === "/admin/articles") return adminArticles(env);
    if (p === "/admin/article/new") return adminArticleForm(env);
    if (p === "/admin/article/edit") return adminArticleForm(env, url.searchParams.get("id"));
    if (p === "/admin/article/save" && m === "POST") return adminArticleSave(req, env);
    if (p === "/admin/article/delete") { await delItem(env, "art:" + url.searchParams.get("id"), "art:list"); return redirect("/admin/articles"); }
    if (p === "/admin/services") return adminServices(env);
    if (p === "/admin/service/new") return adminServiceForm(env);
    if (p === "/admin/service/edit") return adminServiceForm(env, url.searchParams.get("id"));
    if (p === "/admin/service/save" && m === "POST") return adminServiceSave(req, env);
    if (p === "/admin/service/delete") { await delItem(env, "svc:" + url.searchParams.get("id"), "svc:list"); return redirect("/admin/services"); }
    if (p === "/admin/polls") return adminPolls(env);
    if (p === "/admin/poll/new") return adminPollForm(env);
    if (p === "/admin/poll/edit") return adminPollForm(env, url.searchParams.get("id"));
    if (p === "/admin/poll/save" && m === "POST") return adminPollSave(req, env);
    if (p === "/admin/poll/delete") { await delItem(env, "poll:" + url.searchParams.get("id"), "poll:list"); return redirect("/admin/polls"); }
    if (p === "/admin/messages") return adminMessages(env);
    if (p === "/admin/msg/delete") { await delItem(env, "msg:" + url.searchParams.get("id"), "msg:list"); return redirect("/admin/messages"); }
    if (p === "/admin/settings") return adminSettings(env);
    if (p === "/admin/settings/save" && m === "POST") return adminSettingsSave(req, env);
    if (p === "/admin/upload" && m === "POST") return adminUpload(req, env);
    return html("404", 404);
  }
  if (p === "/" || p === "/index.html") return frontHome(env);
  if (p === "/articles") return frontArticles(url, env);
  if (p === "/article") return frontArticle(url.searchParams.get("id"), env);
  return html("404", 404);
}
function headHTML(title, cfg) {
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>' + esc(title || cfg.title) + '</title>'
    + (cfg.favicon ? '<link rel="icon" href="' + esc(cfg.favicon) + '">' : '')
    + '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=Lora:wght@400;500;600;700&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">'
    + '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">'
    + '<style>' + frontCSS() + '</style></head>';
}
function navHTML(cfg) {
  return '<nav class="navbar" id="navbar"><a href="/" class="nav-logo">'
    + (cfg.logo ? '<img src="' + esc(cfg.logo) + '" class="logo-img">' : esc(cfg.title))
    + '</a><div class="nav-links" id="navLinks"><a href="/">首页</a><a href="/#about">关于我们</a><a href="/#services">服务</a><a href="/articles">新闻动态</a><a href="/#contact">联系我们</a></div>'
    + '<button class="mobile-toggle" onclick="document.getElementById(\'navLinks\').classList.toggle(\'active\')"><i class="fas fa-bars"></i></button></nav>';
}
function footHTML(cfg) {
  return '<footer class="footer"><div class="footer-grid"><div><div class="f-brand">' + esc(cfg.title) + '</div><p class="f-desc">' + esc(cfg.desc) + '</p></div>'
    + '<div><div class="f-hd">快速链接</div><div class="f-links"><a href="/">首页</a><a href="/#about">关于我们</a><a href="/#services">服务</a><a href="/articles">新闻</a></div></div>'
    + '<div><div class="f-hd">服务</div><div class="f-links"><a href="/#services">人工智能</a><a href="/#services">云计算</a><a href="/#services">大数据</a></div></div>'
    + '<div><div class="f-hd">联系我们</div><div class="f-links"><a href="mailto:' + esc(cfg.email) + '"><i class="fas fa-envelope"></i> ' + esc(cfg.email) + '</a><a href="tel:' + esc(cfg.phone) + '"><i class="fas fa-phone"></i> ' + esc(cfg.phone) + '</a></div></div></div>'
    + '<div class="f-bottom">&copy; ' + new Date().getFullYear() + ' ' + esc(cfg.title) + ' All Rights Reserved</div></footer>';
}
function scrollJS() {
  return '<script>window.addEventListener("scroll",()=>{const n=document.getElementById("navbar");if(n)n.classList.toggle("scrolled",window.scrollY>50)});const obs=new IntersectionObserver(es=>{es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("visible");obs.unobserve(e.target)}})},{threshold:0.1});document.querySelectorAll(".fade-up").forEach(el=>obs.observe(el))<\/script>';
}
async function frontHome(env) {
  const cfg = await getCfg(env);
  const artList = await getList(env, "art:list");
  const arts = [];
  for (const id of artList.slice(0, 3)) { const a = await getItem(env, "art:" + id); if (a && a.status === "published") arts.push(a); }
  const svcList = await getList(env, "svc:list");
  const svcs = [];
  for (const id of svcList) { const s = await getItem(env, "svc:" + id); if (s) svcs.push(s); }
  const pollList = await getList(env, "poll:list");
  const polls = [];
  for (const id of pollList.slice(0, 3)) { const p = await getItem(env, "poll:" + id); if (p && p.status === "active") polls.push(p); }
  let svcH = svcs.map(s => '<div class="svc-card fade-up"><div class="svc-icon"><i class="fas ' + esc(s.icon) + '"></i></div><h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p></div>').join("");
  let artH = arts.map(a => '<a href="/article?id=' + a.id + '" class="art-card fade-up"><div class="art-card-img" style="background-image:url(\'' + esc(a.image || '') + '\')"></div><div class="art-card-body"><div class="art-cat">' + esc(a.category || "公司动态") + '</div><div class="art-tt">' + esc(a.title) + '</div><div class="art-date">' + fmtDate(a.date) + '</div></div></a>').join("");
  let pollH = polls.map(p => {
    const total = (p.options || []).reduce((s, o) => s + (o.votes || 0), 0);
    let opts = (p.options || []).map((o, i) => {
      const pct = total > 0 ? Math.round((o.votes || 0) / total * 100) : 0;
      return '<div class="poll-opt" onclick="votePoll(\'' + p.id + '\',' + i + ')"><div class="poll-bg"><div class="poll-fill" style="width:' + pct + '%"></div><span class="poll-txt">' + esc(o.text) + '</span><span class="poll-pct">' + pct + '%</span></div></div>';
    }).join("");
    return '<div class="poll-card fade-up"><div class="poll-q">' + esc(p.question) + '</div>' + opts + '<div class="poll-total">共 ' + total + ' 票</div></div>';
  }).join("");
  return html(headHTML(cfg.title, cfg) + '<body>' + navHTML(cfg)
    + '<section class="hero"><div class="hero-bg"></div><div class="hero-content"><h1 class="hero-title">' + esc(cfg.heroTitle) + '</h1><p class="hero-sub">' + esc(cfg.heroSub) + '</p><div class="hero-btns"><a href="/#services" class="btn-p">探索服务</a>&nbsp;&nbsp;<a href="/#contact" class="btn-o">联系我们</a></div></div></section>'
    + '<section class="about" id="about"><div class="about-grid"><div class="fade-up"><div class="sec-tag">关于我们</div><h2 class="sec-tt-l">以科技之力<br>驱动商业未来</h2><p class="about-desc">' + esc(cfg.aboutText) + '</p><div class="stats-row"><div><div class="stat-num">500+</div><div class="stat-lb">企业客户</div></div><div><div class="stat-num">50+</div><div class="stat-lb">专利技术</div></div><div><div class="stat-num">10+</div><div class="stat-lb">年行业经验</div></div></div></div><div class="about-vis fade-up">' + (cfg.aboutImg ? '<img src="' + esc(cfg.aboutImg) + '" class="about-img">' : '<div class="about-ph"><i class="fas fa-building"></i></div>') + '</div></div></section>'
    + '<section class="services" id="services"><div class="sec-hd"><div class="sec-tag">我们的服务</div><h2 class="sec-tt">全方位技术解决方案</h2><p class="sec-st">从咨询到落地，为您提供一站式数字化服务</p></div><div class="svc-grid">' + svcH + '</div></section>'
    + '<section class="news"><div class="sec-hd"><div class="sec-tag">新闻动态</div><h2 class="sec-tt">最新资讯</h2></div><div class="news-grid">' + (artH || '<div class="empty-msg">暂无文章</div>') + '</div><div class="text-c" style="margin-top:2rem"><a href="/articles" class="btn-o">查看全部</a></div></section>'
    + (polls.length > 0 ? '<section class="polls-sec"><div class="sec-hd"><div class="sec-tag">互动投票</div><h2 class="sec-tt">参与我们的调查</h2></div>' + pollH + '</section>' : '')
    + '<section class="contact" id="contact"><div class="contact-grid"><div><div class="sec-tag" style="color:#60a5fa">联系我们</div><h2 class="sec-tt-l" style="color:#fff">与我们取得联系</h2><div class="contact-item"><div class="contact-ic"><i class="fas fa-envelope"></i></div><div><div class="contact-lb">邮箱</div><div class="contact-vl">' + esc(cfg.email) + '</div></div></div><div class="contact-item"><div class="contact-ic"><i class="fas fa-phone"></i></div><div><div class="contact-lb">电话</div><div class="contact-vl">' + esc(cfg.phone) + '</div></div></div><div class="contact-item"><div class="contact-ic"><i class="fas fa-map-marker-alt"></i></div><div><div class="contact-lb">地址</div><div class="contact-vl">' + esc(cfg.addr) + '</div></div></div></div><div><form id="contactForm" onsubmit="submitContact(event)"><input class="form-in" name="name" placeholder="您的姓名" required><input class="form-in" name="email" placeholder="邮箱地址" required><input class="form-in" name="phone" placeholder="联系电话"><textarea class="form-in form-ta" name="message" placeholder="请输入您的留言..." required></textarea><button class="btn-p" type="submit" style="width:100%">发送消息</button><div id="contactMsg" style="color:#4ade80;margin-top:1rem;display:none">消息发送成功！</div></form></div></div></section>'
    + footHTML(cfg) + scrollJS()
    + '<script>async function votePoll(pid,idx){const v=JSON.parse(localStorage.getItem("voted")||"{}");if(v[pid])return alert("您已投过票了");const r=await fetch("/api/vote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pollId:pid,optionIdx:idx})});if(r.ok){v[pid]=true;localStorage.setItem("voted",JSON.stringify(v));location.reload()}}async function submitContact(e){e.preventDefault();const f=document.getElementById("contactForm");const d=Object.fromEntries(new FormData(f));const r=await fetch("/api/contact",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(d)});if(r.ok){document.getElementById("contactMsg").style.display="block";f.reset()}}<\/script></body></html>');
}
async function frontArticles(url, env) {
  const cfg = await getCfg(env), cat = url.searchParams.get("cat") || "", artList = await getList(env, "art:list");
  const arts = [], cats = new Set();
  for (const id of artList) { const a = await getItem(env, "art:" + id); if (a && a.status === "published") { if (a.category) cats.add(a.category); if (!cat || a.category === cat) arts.push(a); } }
  const catTabs = Array.from(cats).map(c => '<a href="/articles?cat=' + encodeURIComponent(c) + '" class="cat-tab ' + (c === cat ? 'active' : '') + '">' + esc(c) + '</a>').join("");
  let cards = arts.map(a => '<a href="/article?id=' + a.id + '" class="art-card fade-up"><div class="art-card-img" style="background-image:url(\'' + esc(a.image || '') + '\')"></div><div class="art-card-body"><div class="art-cat">' + esc(a.category || "公司动态") + '</div><div class="art-tt">' + esc(a.title) + '</div><div class="art-date">' + fmtDate(a.date) + '</div></div></a>').join("");
  return html(headHTML("新闻动态", cfg) + '<body>' + navHTML(cfg) + '<div style="padding:120px 5% 60px"><div class="sec-hd"><div class="sec-tag">新闻动态</div><h2 class="sec-tt">全部资讯</h2></div><div class="cat-tabs"><a href="/articles" class="cat-tab ' + (!cat ? 'active' : '') + '">全部</a>' + catTabs + '</div><div class="news-grid">' + (cards || '<div class="empty-msg">暂无文章</div>') + '</div></div>' + footHTML(cfg) + scrollJS() + '<style>.cat-tabs{display:flex;gap:.75rem;flex-wrap:wrap;justify-content:center;margin-bottom:3rem}.cat-tab{padding:8px 20px;border-radius:50px;border:1px solid #e2e8f0;font-family:"Syne",sans-serif;font-size:.85rem;color:#64748b;transition:all .3s}.cat-tab:hover,.cat-tab.active{background:#2563eb;color:#fff;border-color:#2563eb}</style></body></html>');
}
async function frontArticle(id, env) {
  if (!id) return redirect("/articles");
  const cfg = await getCfg(env), art = await getItem(env, "art:" + id);
  if (!art || art.status !== "published") return html("文章不存在", 404);
  return html(headHTML(art.title, cfg) + '<body>' + navHTML(cfg) + '<article class="art-detail"><a href="/articles" class="back-link"><i class="fas fa-arrow-left"></i> 返回列表</a><div class="art-meta"><span><i class="fas fa-calendar"></i> ' + fmtDate(art.date) + '</span><span><i class="fas fa-folder"></i> ' + esc(art.category || "公司动态") + '</span></div><h1 class="art-dt-tt">' + esc(art.title) + '</h1><div class="art-dt-ct">' + (art.content || '') + '</div></article>' + footHTML(cfg) + scrollJS() + '</body></html>');
}
function adminLoginPage(errMsg) {
  return html('<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>后台管理 - 登录</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=Lora:wght@400;500&display=swap" rel="stylesheet"><style>*{margin:0;padding:0;box-sizing:border-box}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;font-family:"Lora",serif}.lb{background:#1e293b;border-radius:20px;padding:3rem;width:400px;max-width:90vw;text-align:center;border:1px solid rgba(255,255,255,0.06)}.ll{font-family:"Syne",sans-serif;font-size:1.6rem;font-weight:800;background:linear-gradient(135deg,#2563eb,#06b6d4);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:.5rem}.ls{color:#64748b;font-size:.9rem;margin-bottom:2rem}.li{width:100%;padding:14px 18px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:12px;color:#fff;font-family:"Lora",serif;font-size:.95rem;margin-bottom:1rem}.li:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,0.15)}.li::placeholder{color:#475569}.lbtn{width:100%;padding:14px;border-radius:12px;background:linear-gradient(135deg,#2563eb,#06b6d4);color:#fff;border:none;font-family:"Syne",sans-serif;font-weight:600;font-size:1rem;cursor:pointer;transition:all .3s}.lbtn:hover{transform:translateY(-2px);box-shadow:0 8px 25px rgba(37,99,235,0.3)}.le{color:#f87171;font-size:.85rem;margin-bottom:1rem}</style></head><body><div class="lb"><div class="ll">管理系统</div><div class="ls">请输入管理密码</div>' + (errMsg ? '<div class="le">' + esc(errMsg) + '</div>' : '') + '<form method="POST" action="/admin/login"><input type="password" name="password" class="li" placeholder="管理密码" autofocus required><button type="submit" class="lbtn">登 录</button></form></div></body></html>');
}
function adminLayout(title, content, active) {
  const items = [["dashboard","fa-gauge","仪表盘"],["articles","fa-newspaper","文章管理"],["services","fa-server","服务管理"],["polls","fa-chart-pie","投票管理"],["messages","fa-envelope","留言管理"],["settings","fa-cog","网站设置"]];
  const sb = items.map(([k,ic,lb]) => '<a href="/admin/' + k + '" class="sb-item ' + (active === k ? 'active' : '') + '"><i class="fas ' + ic + '"></i> ' + lb + '</a>').join("");
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>' + esc(title) + ' - 后台</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=Lora:wght@400;500&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet"><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css"><style>' + adminCSS() + '</style></head><body><div class="a-layout"><aside class="a-sidebar"><div class="a-logo"><i class="fas fa-cube"></i> 管理后台</div>' + sb + '<a href="/admin/logout" class="sb-item sb-logout"><i class="fas fa-sign-out-alt"></i> 退出登录</a></aside><main class="a-main"><div class="a-content">' + content + '</div></main></div></body></html>';
}
async function adminDashboard(env) {
  const arts=await getList(env,"art:list"),svcs=await getList(env,"svc:list"),polls=await getList(env,"poll:list"),msgs=await getList(env,"msg:list");
  return html(adminLayout("仪表盘",'<div class="a-page-title"><h1>仪表盘</h1><p>网站运营数据概览</p></div><div class="stat-cards"><div class="stat-card"><div class="sc-icon" style="background:rgba(37,99,235,0.1);color:#2563eb"><i class="fas fa-newspaper"></i></div><div class="sc-num">'+arts.length+'</div><div class="sc-lb">文章</div></div><div class="stat-card"><div class="sc-icon" style="background:rgba(6,182,212,0.1);color:#06b6d4"><i class="fas fa-server"></i></div><div class="sc-num">'+svcs.length+'</div><div class="sc-lb">服务</div></div><div class="stat-card"><div class="sc-icon" style="background:rgba(168,85,247,0.1);color:#a855f7"><i class="fas fa-chart-pie"></i></div><div class="sc-num">'+polls.length+'</div><div class="sc-lb">投票</div></div><div class="stat-card"><div class="sc-icon" style="background:rgba(34,197,94,0.1);color:#22c55e"><i class="fas fa-envelope"></i></div><div class="sc-num">'+msgs.length+'</div><div class="sc-lb">留言</div></div></div><div class="a-card"><h3>快速操作</h3><div class="quick-actions"><a href="/admin/article/new" class="qa-btn"><i class="fas fa-plus"></i> 新建文章</a><a href="/admin/service/new" class="qa-btn"><i class="fas fa-plus"></i> 新增服务</a><a href="/admin/poll/new" class="qa-btn"><i class="fas fa-plus"></i> 新建投票</a><a href="/" target="_blank" class="qa-btn"><i class="fas fa-external-link-alt"></i> 查看网站</a></div></div>',"dashboard"));
}
async function adminArticles(env) {
  const list=await getList(env,"art:list"); let rows="";
  for(const id of list){const a=await getItem(env,"art:"+id);if(!a)continue;rows+='<tr><td>'+esc(a.title)+'</td><td>'+(a.category||"-")+'</td><td><span class="badge '+(a.status==="published"?"badge-ok":"badge-draft")+'">'+(a.status==="published"?"已发布":"草稿")+'</span></td><td>'+fmtDate(a.date)+'</td><td class="td-ops"><a href="/admin/article/edit?id='+a.id+'" class="op-btn"><i class="fas fa-edit"></i></a><a href="/admin/article/delete?id='+a.id+'" class="op-btn op-del" onclick="return confirm(\'确认删除？\')"><i class="fas fa-trash"></i></a></td></tr>';}
  return html(adminLayout("文章管理",'<div class="a-page-title"><h1>文章管理</h1><a href="/admin/article/new" class="a-btn-primary"><i class="fas fa-plus"></i> 新建文章</a></div><div class="a-card"><table class="a-table"><thead><tr><th>标题</th><th>分类</th><th>状态</th><th>日期</th><th>操作</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="empty-cell">暂无文章</td></tr>')+'</tbody></table></div>',"articles"));
}
async function adminArticleForm(env, id) {
  let art={title:"",content:"",category:"公司动态",image:"",status:"published"};
  if(id){const d=await getItem(env,"art:"+id);if(d)art=d;}
  const isE=!!id;
  const c='<div class="a-page-title"><h1>'+(isE?"编辑文章":"新建文章")+'</h1></div><form id="artForm" onsubmit="saveArticle(event)"><input type="hidden" name="id" value="'+(id?esc(id):"")+'"><div class="form-row"><div class="form-col"><label>文章标题</label><input name="title" class="a-input" value="'+esc(art.title)+'" required></div><div class="form-col"><label>分类</label><input name="category" class="a-input" value="'+esc(art.category)+'" placeholder="如：公司动态、行业资讯"></div></div><div class="form-row"><div class="form-col"><label>封面图片</label><div class="img-upload" onclick="document.getElementById(\'artImgFile\').click()"><input type="file" id="artImgFile" accept="image/*" style="display:none" onchange="uploadArtImg(this)"><input type="hidden" name="image" value="'+esc(art.image)+'"><div id="artImgPreview" class="img-preview">'+(art.image?'<img src="'+esc(art.image)+'">':'<i class="fas fa-cloud-upload-alt"></i><span>点击上传封面</span>')+'</div></div></div><div class="form-col"><label>状态</label><select name="status" class="a-input"><option value="published" '+(art.status==="published"?"selected":"")+'>已发布</option><option value="draft" '+(art.status==="draft"?"selected":"")+'>草稿</option></select></div></div><div class="form-group"><label>文章内容</label><div id="quill-toolbar"><span class="ql-formats"><select class="ql-header"><option value="1">标题1</option><option value="2">标题2</option><option value="3">标题3</option><option selected>正文</option></select></span><span class="ql-formats"><button class="ql-bold"></button><button class="ql-underline"></button><button class="ql-italic"></button><button class="ql-strike"></button></span><span class="ql-formats"><button class="ql-list" value="ordered"></button><button class="ql-list" value="bullet"></button><button class="ql-blockquote"></button><button class="ql-code-block"></button></span><span class="ql-formats"><button class="ql-link"></button><button class="ql-image"></button></span><span class="ql-formats"><select class="ql-color"></select><select class="ql-background"></select></span><span class="ql-formats"><button class="ql-clean"></button></span></div><div id="quill-editor" style="min-height:300px">'+(art.content||'')+'</div></div><input type="hidden" name="content" id="artContent"><div class="form-actions"><a href="/admin/articles" class="a-btn-secondary">取消</a><button type="submit" class="a-btn-primary"><i class="fas fa-save"></i> 保存文章</button></div></form><link href="https://cdn.quilljs.com/1.3.7/quill.snow.css" rel="stylesheet"><script src="https://cdn.quilljs.com/1.3.7/quill.min.js"><\/script><script>const quill=new Quill("#quill-editor",{theme:"snow",modules:{toolbar:"#quill-toolbar"}});quill.getModule("toolbar").addHandler("image",function(){const input=document.createElement("input");input.type="file";input.accept="image/*";input.click();input.onchange=async()=>{const fd=new FormData();fd.append("file",input.files[0]);const r=await fetch("/admin/upload",{method:"POST",body:fd});const d=await r.json();if(d.url){const range=quill.getSelection(true);quill.insertEmbed(range.index,"image",d.url)}}});async function saveArticle(e){e.preventDefault();document.getElementById("artContent").value=quill.root.innerHTML;const fd=new FormData(document.getElementById("artForm"));const r=await fetch("/admin/article/save",{method:"POST",body:fd});if(r.ok)window.location.href="/admin/articles"}async function uploadArtImg(inp){if(!inp.files[0])return;const fd=new FormData();fd.append("file",inp.files[0]);const r=await fetch("/admin/upload",{method:"POST",body:fd});const d=await r.json();if(d.url){document.querySelector(\'input[name="image"]\').value=d.url;document.getElementById("artImgPreview").innerHTML=\'<img src="\'+d.url+\'">\';}}<\/script>';
  return html(adminLayout(isE?"编辑文章":"新建文章",c,"articles"));
}
async function adminArticleSave(req, env) {
  const fd=await req.formData(),id=fd.get("id");
  const data={title:fd.get("title")||"",content:fd.get("content")||"",category:fd.get("category")||"公司动态",image:fd.get("image")||"",status:fd.get("status")||"published",date:new Date().toISOString()};
  if(id){const old=await getItem(env,"art:"+id);if(old)data.date=old.date;data.id=id;await saveItem(env,"art:"+id,data);}
  else await addItem(env,"art:","art:list",data);
  return redirect("/admin/articles");
}
async function adminServices(env) {
  const list=await getList(env,"svc:list"); let rows="";
  for(const id of list){const s=await getItem(env,"svc:"+id);if(!s)continue;rows+='<tr><td><i class="fas '+esc(s.icon)+'" style="color:#2563eb;margin-right:8px"></i>'+esc(s.title)+'</td><td>'+esc(s.desc).slice(0,60)+'</td><td class="td-ops"><a href="/admin/service/edit?id='+s.id+'" class="op-btn"><i class="fas fa-edit"></i></a><a href="/admin/service/delete?id='+s.id+'" class="op-btn op-del" onclick="return confirm(\'确认删除？\')"><i class="fas fa-trash"></i></a></td></tr>';}
  return html(adminLayout("服务管理",'<div class="a-page-title"><h1>服务管理</h1><a href="/admin/service/new" class="a-btn-primary"><i class="fas fa-plus"></i> 新增服务</a></div><div class="a-card"><table class="a-table"><thead><tr><th>服务</th><th>描述</th><th>操作</th></tr></thead><tbody>'+(rows||'<tr><td colspan="3" class="empty-cell">暂无服务</td></tr>')+'</tbody></table></div>',"services"));
}
async function adminServiceForm(env, id) {
  let svc={icon:"fa-cog",title:"",desc:""};
  if(id){const d=await getItem(env,"svc:"+id);if(d)svc=d;}
  const icons=["fa-brain","fa-cloud","fa-chart-line","fa-laptop-code","fa-shield-halved","fa-microchip","fa-database","fa-code","fa-robot","fa-network-wired","fa-mobile-alt","fa-cogs","fa-rocket","fa-lightbulb","fa-bolt","fa-globe","fa-lock","fa-wifi","fa-server","fa-cog"];
  const opts=icons.map(i=>'<option value="'+i+'" '+(svc.icon===i?"selected":"")+'">'+i.replace("fa-","")+'</option>').join("");
  return html(adminLayout(id?"编辑服务":"新增服务",'<div class="a-page-title"><h1>'+(id?"编辑服务":"新增服务")+'</h1></div><form method="POST" action="/admin/service/save"><input type="hidden" name="id" value="'+(id?esc(id):"")+'"><div class="form-group"><label>图标</label><select name="icon" class="a-input">'+opts+'</select></div><div class="form-group"><label>服务名称</label><input name="title" class="a-input" value="'+esc(svc.title)+'" required></div><div class="form-group"><label>服务描述</label><textarea name="desc" class="a-input" rows="4" required>'+esc(svc.desc)+'</textarea></div><div class="form-actions"><a href="/admin/services" class="a-btn-secondary">取消</a><button type="submit" class="a-btn-primary"><i class="fas fa-save"></i> 保存</button></div></form>',"services"));
}
async function adminServiceSave(req, env) {
  const fd=await req.formData(),id=fd.get("id");
  const data={icon:fd.get("icon")||"fa-cog",title:fd.get("title")||"",desc:fd.get("desc")||""};
  if(id){data.id=id;await saveItem(env,"svc:"+id,data);}else await addItem(env,"svc:","svc:list",data);
  return redirect("/admin/services");
}
async function adminPolls(env) {
  const list=await getList(env,"poll:list"); let rows="";
  for(const id of list){const p=await getItem(env,"poll:"+id);if(!p)continue;const total=(p.options||[]).reduce((s,o)=>s+(o.votes||0),0);
    rows+='<tr><td>'+esc(p.question)+'</td><td>'+(p.options||[]).length+' 选项</td><td>'+total+' 票</td><td><span class="badge '+(p.status==="active"?"badge-ok":"badge-draft")+'">'+(p.status==="active"?"进行中":"已结束")+'</span></td><td class="td-ops"><a href="/admin/poll/edit?id='+p.id+'" class="op-btn"><i class="fas fa-edit"></i></a><a href="/admin/poll/delete?id='+p.id+'" class="op-btn op-del" onclick="return confirm(\'确认删除？\')"><i class="fas fa-trash"></i></a></td></tr>';}
  return html(adminLayout("投票管理",'<div class="a-page-title"><h1>投票管理</h1><a href="/admin/poll/new" class="a-btn-primary"><i class="fas fa-plus"></i> 新建投票</a></div><div class="a-card"><table class="a-table"><thead><tr><th>问题</th><th>选项</th><th>票数</th><th>状态</th><th>操作</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="empty-cell">暂无投票</td></tr>')+'</tbody></table></div>',"polls"));
}
async function adminPollForm(env, id) {
  let poll={question:"",options:[{text:"",votes:0},{text:"",votes:0}],status:"active"};
  if(id){const d=await getItem(env,"poll:"+id);if(d)poll=d;}
  const optInputs=(poll.options||[]).map((o,i)=>'<div class="opt-row"><input name="option_'+i+'" class="a-input" value="'+esc(o.text)+'" placeholder="选项 '+(i+1)+'"><span class="opt-votes">'+(o.votes||0)+' 票</span></div>').join("");
  const c='<div class="a-page-title"><h1>'+(id?"编辑投票":"新建投票")+'</h1></div><form id="pollForm" onsubmit="savePoll(event)"><input type="hidden" name="id" value="'+(id?esc(id):"")+'"><div class="form-group"><label>投票问题</label><input name="question" class="a-input" value="'+esc(poll.question)+'" required></div><div class="form-group"><label>选项</label><div id="optContainer">'+optInputs+'</div><button type="button" class="a-btn-secondary" onclick="addOpt()" style="margin-top:.5rem"><i class="fas fa-plus"></i> 添加选项</button></div><div class="form-group"><label>状态</label><select name="status" class="a-input"><option value="active" '+(poll.status==="active"?"selected":"")+'>进行中</option><option value="closed" '+(poll.status==="closed"?"selected":"")+'>已结束</option></select></div><div class="form-actions"><a href="/admin/polls" class="a-btn-secondary">取消</a><button type="submit" class="a-btn-primary"><i class="fas fa-save"></i> 保存</button></div></form><script>let oc='+(poll.options||[]).length+';const ex='+JSON.stringify(poll.options||[])+';function addOpt(){const c=document.getElementById("optContainer");const d=document.createElement("div");d.className="opt-row";d.innerHTML="<input name=option_"+oc+" class=a-input placeholder=选项 "+(oc+1)+"><span class=opt-votes>0 票</span>";c.appendChild(d);oc++}async function savePoll(e){e.preventDefault();const fd=new FormData(document.getElementById("pollForm"));const opts=[];for(let i=0;i<oc;i++){const t=fd.get("option_"+i);if(t&&t.trim())opts.push({text:t.trim(),votes:ex[i]&&ex[i].text===t.trim()?(ex[i].votes||0):0})}fd.append("options_json",JSON.stringify(opts));await fetch("/admin/poll/save",{method:"POST",body:fd});window.location.href="/admin/polls"}<\/script>';
  return html(adminLayout(id?"编辑投票":"新建投票",c,"polls"));
}
async function adminPollSave(req, env) {
  const fd=await req.formData(),id=fd.get("id");
  const data={question:fd.get("question")||"",options:JSON.parse(fd.get("options_json")||"[]"),status:fd.get("status")||"active"};
  if(id){data.id=id;await saveItem(env,"poll:"+id,data);}else await addItem(env,"poll:","poll:list",data);
  return redirect("/admin/polls");
}
async function adminMessages(env) {
  const list=await getList(env,"msg:list"); let rows="";
  for(const id of list){const m=await getItem(env,"msg:"+id);if(!m)continue;
    rows+='<tr><td>'+esc(m.name)+'</td><td>'+esc(m.email)+'</td><td>'+(m.phone||'-')+'</td><td>'+esc(m.message).slice(0,80)+'</td><td>'+fmtDate(m.date)+'</td><td class="td-ops"><a href="/admin/msg/delete?id='+m.id+'" class="op-btn op-del" onclick="return confirm(\'确认删除？\')"><i class="fas fa-trash"></i></a></td></tr>';}
  return html(adminLayout("留言管理",'<div class="a-page-title"><h1>客户留言</h1></div><div class="a-card"><table class="a-table"><thead><tr><th>姓名</th><th>邮箱</th><th>电话</th><th>留言</th><th>日期</th><th>操作</th></tr></thead><tbody>'+(rows||'<tr><td colspan="6" class="empty-cell">暂无留言</td></tr>')+'</tbody></table></div>',"messages"));
}
async function adminSettings(env) {
  const cfg=await getCfg(env);
  const c='<div class="a-page-title"><h1>网站设置</h1></div><form id="settingsForm" onsubmit="saveSettings(event)"><div class="a-card"><h3><i class="fas fa-palette"></i> 品牌信息</h3><div class="form-row"><div class="form-col"><label>网站标题</label><input name="title" class="a-input" value="'+esc(cfg.title)+'"></div><div class="form-col"><label>网站描述</label><input name="desc" class="a-input" value="'+esc(cfg.desc)+'"></div></div><div class="form-row"><div class="form-col"><label>网站图标</label><div class="img-upload" onclick="document.getElementById(\'faviconFile\').click()"><input type="file" id="faviconFile" accept="image/*" style="display:none" onchange="uploadImg(this,\'favicon\')"><input type="hidden" name="favicon" value="'+esc(cfg.favicon)+'"><div id="faviconPreview" class="img-preview img-sm">'+(cfg.favicon?'<img src="'+esc(cfg.favicon)+'">':'<i class="fas fa-image"></i><span>上传图标</span>')+'</div></div></div><div class="form-col"><label>网站Logo</label><div class="img-upload" onclick="document.getElementById(\'logoFile\').click()"><input type="file" id="logoFile" accept="image/*" style="display:none" onchange="uploadImg(this,\'logo\')"><input type="hidden" name="logo" value="'+esc(cfg.logo)+'"><div id="logoPreview" class="img-preview">'+(cfg.logo?'<img src="'+esc(cfg.logo)+'">':'<i class="fas fa-image"></i><span>上传Logo</span>')+'</div></div></div></div></div><div class="a-card"><h3><i class="fas fa-home"></i> 首页横幅</h3><div class="form-group"><label>主标题</label><input name="heroTitle" class="a-input" value="'+esc(cfg.heroTitle)+'"></div><div class="form-group"><label>副标题</label><textarea name="heroSub" class="a-input" rows="2">'+esc(cfg.heroSub)+'</textarea></div></div><div class="a-card"><h3><i class="fas fa-building"></i> 关于我们</h3><div class="form-group"><label>公司简介</label><textarea name="aboutText" class="a-input" rows="5">'+esc(cfg.aboutText)+'</textarea></div><div class="form-group"><label>关于图片</label><div class="img-upload" onclick="document.getElementById(\'aboutImgFile\').click()"><input type="file" id="aboutImgFile" accept="image/*" style="display:none" onchange="uploadImg(this,\'aboutImg\')"><input type="hidden" name="aboutImg" value="'+esc(cfg.aboutImg)+'"><div id="aboutImgPreview" class="img-preview">'+(cfg.aboutImg?'<img src="'+esc(cfg.aboutImg)+'">':'<i class="fas fa-image"></i><span>上传图片</span>')+'</div></div></div></div><div class="a-card"><h3><i class="fas fa-address-book"></i> 联系方式</h3><div class="form-row"><div class="form-col"><label>邮箱</label><input name="email" class="a-input" value="'+esc(cfg.email)+'"></div><div class="form-col"><label>电话</label><input name="phone" class="a-input" value="'+esc(cfg.phone)+'"></div></div><div class="form-group"><label>地址</label><input name="addr" class="a-input" value="'+esc(cfg.addr)+'"></div></div><div class="a-card"><h3><i class="fas fa-key"></i> 修改密码</h3><div class="form-group"><label>新密码 (留空则不修改)</label><input type="password" name="newPwd" class="a-input" placeholder="输入新密码"></div></div><div class="form-actions"><button type="submit" class="a-btn-primary"><i class="fas fa-save"></i> 保存设置</button></div></form><script>async function uploadImg(inp,name){if(!inp.files[0])return;const fd=new FormData();fd.append("file",inp.files[0]);const r=await fetch("/admin/upload",{method:"POST",body:fd});const d=await r.json();if(d.url){document.querySelector(\'input[name="\'+name+\'"]\').value=d.url;document.getElementById(name+"Preview").innerHTML=\'<img src="\'+d.url+\'">\';}}async function saveSettings(e){e.preventDefault();await fetch("/admin/settings/save",{method:"POST",body:new FormData(document.getElementById("settingsForm"))});alert("设置已保存");location.reload()}<\/script>';
  return html(adminLayout("网站设置",c,"settings"));
}
async function adminSettingsSave(req, env) {
  const fd=await req.formData(),cfg=await getCfg(env);
  cfg.title=fd.get("title")||cfg.title;cfg.desc=fd.get("desc")||cfg.desc;
  cfg.heroTitle=fd.get("heroTitle")||cfg.heroTitle;cfg.heroSub=fd.get("heroSub")||cfg.heroSub;
  cfg.logo=fd.get("logo")||"";cfg.favicon=fd.get("favicon")||"";
  cfg.email=fd.get("email")||cfg.email;cfg.phone=fd.get("phone")||cfg.phone;cfg.addr=fd.get("addr")||cfg.addr;
  cfg.aboutText=fd.get("aboutText")||cfg.aboutText;cfg.aboutImg=fd.get("aboutImg")||"";
  const newPwd=fd.get("newPwd");
  if(newPwd&&newPwd.trim())cfg.pwdHash=await hashPwd(newPwd.trim());
  await saveItem(env,"cfg",cfg);
  return json({ok:true});
}
async function apiVote(req, env) {
  const{pollId,optionIdx}=await req.json();
  if(!pollId||optionIdx===undefined)return json({error:"Invalid"},400);
  const poll=await getItem(env,"poll:"+pollId);
  if(!poll||poll.status!=="active")return json({error:"Not found"},404);
  if(!poll.options[optionIdx])return json({error:"Invalid option"},400);
  poll.options[optionIdx].votes=(poll.options[optionIdx].votes||0)+1;
  await saveItem(env,"poll:"+pollId,poll);
  return json({ok:true});
}
async function apiContact(req, env) {
  const data=await req.json();
  if(!data.name||!data.message)return json({error:"Required"},400);
  await addItem(env,"msg:","msg:list",{name:data.name,email:data.email||"",phone:data.phone||"",message:data.message,date:new Date().toISOString()});
  return json({ok:true});
}
function frontCSS() {
  return '*,*::before,*::after{margin:0;padding:0;box-sizing:border-box}html{scroll-behavior:smooth}body{font-family:"Lora",serif;color:#1e293b;line-height:1.7;background:#fff}h1,h2,h3,h4,h5,h6{font-family:"Syne",sans-serif;font-weight:700;line-height:1.3}a{color:inherit;text-decoration:none}img{max-width:100%}.navbar{position:fixed;top:0;left:0;right:0;z-index:100;height:72px;display:flex;align-items:center;justify-content:space-between;padding:0 5%;background:rgba(255,255,255,0.92);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-bottom:1px solid rgba(0,0,0,0.04);transition:all .3s}.navbar.scrolled{box-shadow:0 4px 20px rgba(0,0,0,0.06)}.nav-logo{font-family:"Syne",sans-serif;font-weight:800;font-size:1.4rem;background:linear-gradient(135deg,#2563eb,#06b6d4);-webkit-background-clip:text;-webkit-text-fill-color:transparent}.logo-img{height:36px;vertical-align:middle}.nav-links{display:flex;gap:2rem;align-items:center}.nav-links a{font-family:"Syne",sans-serif;font-weight:500;font-size:.9rem;color:#475569;position:relative;transition:color .3s}.nav-links a::after{content:"";position:absolute;bottom:-4px;left:0;width:0;height:2px;background:linear-gradient(135deg,#2563eb,#06b6d4);transition:width .3s}.nav-links a:hover{color:#2563eb}.nav-links a:hover::after{width:100%}.mobile-toggle{display:none;background:none;border:none;font-size:1.3rem;color:#475569;cursor:pointer}.hero{position:relative;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;overflow:hidden;text-align:center}.hero-bg{position:absolute;inset:0;background:radial-gradient(ellipse at 20% 50%,rgba(37,99,235,0.3),transparent 60%),radial-gradient(ellipse at 80% 20%,rgba(6,182,212,0.2),transparent 50%),radial-gradient(ellipse at 60% 80%,rgba(37,99,235,0.15),transparent 40%);animation:heroF 10s ease-in-out infinite alternate}@keyframes heroF{0%{transform:scale(1) translate(0)}100%{transform:scale(1.05) translate(-2%,2%)}}.hero-content{position:relative;z-index:2;padding:2rem}.hero-title{font-size:clamp(2.5rem,6vw,4.5rem);font-weight:800;background:linear-gradient(135deg,#fff,#93c5fd);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:1.5rem;animation:fadeUp 1s ease forwards}.hero-sub{font-size:clamp(1rem,2vw,1.25rem);color:#94a3b8;max-width:640px;margin:0 auto 2.5rem;line-height:1.9;animation:fadeUp 1s ease .2s forwards;opacity:0}@keyframes fadeUp{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:translateY(0)}}.hero-btns{animation:fadeUp 1s ease .4s forwards;opacity:0}.btn-p{display:inline-block;padding:14px 36px;border-radius:50px;background:linear-gradient(135deg,#2563eb,#06b6d4);color:#fff;font-family:"Syne",sans-serif;font-weight:600;font-size:.95rem;transition:all .3s;border:none;cursor:pointer;box-shadow:0 4px 15px rgba(37,99,235,0.3)}.btn-p:hover{transform:translateY(-2px);box-shadow:0 8px 25px rgba(37,99,235,0.4)}.btn-o{display:inline-block;padding:14px 36px;border-radius:50px;border:2px solid #2563eb;color:#2563eb;font-family:"Syne",sans-serif;font-weight:600;font-size:.95rem;transition:all .3s;background:transparent;cursor:pointer}.btn-o:hover{background:#2563eb;color:#fff}.sec-hd{text-align:center;margin-bottom:4rem}.sec-tag{font-family:"DM Mono",monospace;font-size:.8rem;letter-spacing:.15em;text-transform:uppercase;color:#2563eb;margin-bottom:.75rem}.sec-tt{font-size:clamp(1.8rem,3.5vw,2.8rem);font-weight:800;color:#0f172a;margin-bottom:1rem}.sec-st{font-size:1.05rem;color:#64748b;max-width:600px;margin:0 auto}.sec-tt-l{font-size:clamp(1.6rem,3vw,2.4rem);font-weight:800;color:#0f172a;margin-bottom:1.5rem}.about{padding:100px 5%;background:#fff}.about-grid{display:grid;grid-template-columns:1fr 1fr;gap:5rem;align-items:center;max-width:1200px;margin:0 auto}.about-desc{font-size:1.05rem;color:#475569;line-height:1.9;margin-bottom:2rem}.stats-row{display:flex;gap:3rem;margin-top:2rem}.stat-num{font-family:"Syne",sans-serif;font-size:2.5rem;font-weight:800;background:linear-gradient(135deg,#2563eb,#06b6d4);-webkit-background-clip:text;-webkit-text-fill-color:transparent}.stat-lb{font-size:.85rem;color:#94a3b8;font-family:"DM Mono",monospace}.about-img{border-radius:20px;box-shadow:0 20px 40px rgba(0,0,0,0.1);width:100%}.about-ph{width:100%;aspect-ratio:4/3;border-radius:20px;background:linear-gradient(135deg,#e0e7ff,#cffafe);display:flex;align-items:center;justify-content:center;font-size:5rem;color:#2563eb;opacity:.3}.services{padding:100px 5%;background:#f8fafc}.svc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:1.5rem;max-width:1200px;margin:0 auto}.svc-card{background:#fff;border-radius:16px;padding:2.5rem 2rem;border:1px solid #e2e8f0;transition:all .4s;position:relative;overflow:hidden}.svc-card::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(135deg,#2563eb,#06b6d4);transform:scaleX(0);transition:transform .4s;transform-origin:left}.svc-card:hover{transform:translateY(-8px);box-shadow:0 20px 40px rgba(0,0,0,0.08);border-color:transparent}.svc-card:hover::before{transform:scaleX(1)}.svc-icon{width:56px;height:56px;border-radius:14px;background:linear-gradient(135deg,rgba(37,99,235,0.1),rgba(6,182,212,0.1));display:flex;align-items:center;justify-content:center;font-size:1.4rem;color:#2563eb;margin-bottom:1.5rem}.svc-card h3{font-size:1.15rem;font-weight:700;margin-bottom:.75rem}.svc-card p{font-size:.92rem;color:#64748b;line-height:1.7}.news{padding:100px 5%;background:#fff}.news-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1.5rem;max-width:1200px;margin:0 auto}.art-card{border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;transition:all .4s;background:#fff;display:block}.art-card:hover{transform:translateY(-4px);box-shadow:0 16px 32px rgba(0,0,0,0.08)}.art-card-img{height:200px;background:linear-gradient(135deg,#2563eb,#06b6d4);background-size:cover;background-position:center}.art-card-body{padding:1.5rem}.art-cat{font-family:"DM Mono",monospace;font-size:.72rem;text-transform:uppercase;letter-spacing:.12em;color:#2563eb;margin-bottom:.5rem}.art-tt{font-size:1.1rem;font-weight:700;margin-bottom:.75rem;color:#0f172a}.art-date{font-family:"DM Mono",monospace;font-size:.78rem;color:#94a3b8}.empty-msg{text-align:center;color:#94a3b8;padding:3rem}.polls-sec{padding:100px 5%;background:#f8fafc}.poll-card{background:#fff;border-radius:16px;padding:2rem;border:1px solid #e2e8f0;max-width:640px;margin:0 auto 2rem}.poll-q{font-size:1.15rem;font-weight:700;margin-bottom:1.5rem}.poll-opt{margin-bottom:.75rem;cursor:pointer}.poll-bg{background:#f1f5f9;border-radius:10px;height:48px;position:relative;overflow:hidden;transition:background .3s}.poll-bg:hover{background:#e2e8f0}.poll-fill{position:absolute;top:0;left:0;bottom:0;background:linear-gradient(135deg,rgba(37,99,235,0.12),rgba(6,182,212,0.12));border-radius:10px;transition:width .6s}.poll-txt{position:absolute;top:50%;left:1rem;transform:translateY(-50%);font-family:"Syne",sans-serif;font-size:.9rem;font-weight:600;z-index:1}.poll-pct{position:absolute;top:50%;right:1rem;transform:translateY(-50%);font-family:"DM Mono",monospace;font-size:.82rem;color:#64748b;z-index:1}.poll-total{text-align:center;font-family:"DM Mono",monospace;font-size:.82rem;color:#94a3b8;margin-top:1rem}.contact{padding:100px 5%;background:#0f172a}.contact-grid{display:grid;grid-template-columns:1fr 1fr;gap:5rem;max-width:1200px;margin:0 auto;align-items:start}.contact-item{display:flex;gap:1rem;margin-bottom:2rem;align-items:flex-start}.contact-ic{width:48px;height:48px;border-radius:12px;background:rgba(37,99,235,0.15);display:flex;align-items:center;justify-content:center;color:#60a5fa;flex-shrink:0}.contact-lb{font-family:"DM Mono",monospace;font-size:.75rem;color:#64748b;text-transform:uppercase;letter-spacing:.1em;margin-bottom:.25rem}.contact-vl{font-family:"Lora",serif;color:#e2e8f0}.form-in{width:100%;padding:14px 18px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:12px;color:#fff;font-family:"Lora",serif;font-size:.95rem;transition:all .3s;margin-bottom:1rem}.form-in::placeholder{color:#64748b}.form-in:focus{outline:none;border-color:#2563eb;background:rgba(255,255,255,0.08)}.form-ta{resize:vertical;min-height:120px}.footer{padding:60px 5% 30px;background:#020617;color:#94a3b8}.footer-grid{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:3rem;max-width:1200px;margin:0 auto;padding-bottom:3rem;border-bottom:1px solid rgba(255,255,255,0.06)}.f-brand{font-family:"Syne",sans-serif;font-size:1.3rem;font-weight:800;color:#fff;margin-bottom:1rem}.f-desc{font-size:.9rem;line-height:1.7}.f-hd{font-family:"Syne",sans-serif;font-weight:700;font-size:.9rem;color:#fff;margin-bottom:1rem;text-transform:uppercase;letter-spacing:.05em}.f-links a{display:block;margin-bottom:.75rem;font-size:.9rem;transition:color .3s}.f-links a:hover{color:#60a5fa}.f-bottom{text-align:center;padding-top:2rem;font-family:"DM Mono",monospace;font-size:.8rem}.text-c{text-align:center;padding:2rem 0}.fade-up{opacity:0;transform:translateY(30px);transition:opacity .7s,transform .7s}.fade-up.visible{opacity:1;transform:translateY(0)}.art-detail{max-width:800px;margin:0 auto;padding:100px 5% 60px}.art-meta{display:flex;gap:1.5rem;align-items:center;margin-bottom:2rem;font-family:"DM Mono",monospace;font-size:.82rem;color:#94a3b8}.art-meta i{margin-right:.5rem}.art-dt-tt{font-size:clamp(1.8rem,4vw,2.8rem);font-weight:800;margin-bottom:1.5rem}.art-dt-ct{font-size:1.05rem;line-height:2;color:#334155}.art-dt-ct h1,.art-dt-ct h2,.art-dt-ct h3{font-family:"Syne",sans-serif;margin:2rem 0 1rem}.art-dt-ct img{max-width:100%;border-radius:12px;margin:1.5rem 0}.art-dt-ct a{color:#2563eb;text-decoration:underline}.art-dt-ct blockquote{border-left:4px solid #2563eb;padding:1rem 1.5rem;margin:1.5rem 0;background:#f8fafc;border-radius:0 12px 12px 0}.back-link{display:inline-flex;align-items:center;gap:.5rem;color:#2563eb;font-family:"Syne",sans-serif;font-weight:600;margin-bottom:2rem}@media(max-width:768px){.nav-links{display:none;position:fixed;top:72px;left:0;right:0;background:#fff;flex-direction:column;padding:1.5rem;gap:1rem;box-shadow:0 10px 30px rgba(0,0,0,0.1)}.nav-links.active{display:flex}.mobile-toggle{display:block}.about-grid,.contact-grid{grid-template-columns:1fr;gap:2rem}.stats-row{flex-wrap:wrap;gap:1.5rem}.footer-grid{grid-template-columns:1fr;gap:2rem}.svc-grid,.news-grid{grid-template-columns:1fr}}';
}
function adminCSS() {
  return '*{margin:0;padding:0;box-sizing:border-box}body{font-family:"Lora",serif;background:#f1f5f9;color:#1e293b}h1,h2,h3,h4{font-family:"Syne",sans-serif;font-weight:700;line-height:1.3}a{color:inherit;text-decoration:none}.a-layout{display:flex;min-height:100vh}.a-sidebar{width:240px;background:#0f172a;color:#94a3b8;padding:1.5rem 0;position:fixed;top:0;bottom:0;left:0;overflow-y:auto}.a-logo{font-family:"Syne",sans-serif;font-size:1.1rem;font-weight:700;color:#fff;padding:0 1.5rem 1.5rem;margin-bottom:1rem;border-bottom:1px solid rgba(255,255,255,0.06)}.a-logo i{margin-right:.5rem;color:#2563eb}.sb-item{display:flex;align-items:center;gap:.75rem;padding:12px 1.5rem;font-family:"Syne",sans-serif;font-size:.9rem;color:#94a3b8;transition:all .2s;cursor:pointer}.sb-item:hover{background:rgba(255,255,255,0.05);color:#fff}.sb-item.active{background:rgba(37,99,235,0.15);color:#60a5fa;border-right:3px solid #2563eb}.sb-logout{margin-top:auto;color:#f87171!important}.a-main{flex:1;margin-left:240px;padding:2rem}.a-content{max-width:1100px}.a-page-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:2rem;flex-wrap:wrap;gap:1rem}.a-page-title h1{font-size:1.6rem;font-weight:800;color:#0f172a}.a-page-title p{color:#64748b;font-size:.9rem;width:100%}.stat-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:1rem;margin-bottom:2rem}.stat-card{background:#fff;border-radius:16px;padding:1.5rem;border:1px solid #e2e8f0}.sc-icon{width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;margin-bottom:1rem}.sc-num{font-family:"Syne",sans-serif;font-size:2rem;font-weight:800;color:#0f172a}.sc-lb{font-family:"DM Mono",monospace;font-size:.8rem;color:#94a3b8;margin-top:.25rem}.a-card{background:#fff;border-radius:16px;padding:1.5rem 2rem;border:1px solid #e2e8f0;margin-bottom:1.5rem}.a-card h3{font-size:1.1rem;margin-bottom:1.5rem;color:#0f172a;display:flex;align-items:center;gap:.5rem}.a-card h3 i{color:#2563eb}.a-table{width:100%;border-collapse:collapse}.a-table th{text-align:left;padding:12px 16px;font-family:"Syne",sans-serif;font-size:.82rem;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.05em;border-bottom:2px solid #e2e8f0}.a-table td{padding:12px 16px;font-size:.9rem;border-bottom:1px solid #f1f5f9}.a-table tr:hover td{background:#f8fafc}.empty-cell{text-align:center;color:#94a3b8;padding:3rem!important}.td-ops{display:flex;gap:.5rem}.op-btn{width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#f1f5f9;color:#475569;transition:all .2s;font-size:.85rem}.op-btn:hover{background:#e2e8f0}.op-del:hover{background:#fef2f2;color:#ef4444}.badge{display:inline-block;padding:4px 12px;border-radius:50px;font-family:"DM Mono",monospace;font-size:.75rem;font-weight:500}.badge-ok{background:#dcfce7;color:#16a34a}.badge-draft{background:#fef3c7;color:#d97706}.a-btn-primary{display:inline-flex;align-items:center;gap:.5rem;padding:10px 24px;border-radius:10px;background:linear-gradient(135deg,#2563eb,#06b6d4);color:#fff;font-family:"Syne",sans-serif;font-weight:600;font-size:.9rem;border:none;cursor:pointer;transition:all .3s}.a-btn-primary:hover{transform:translateY(-1px);box-shadow:0 4px 12px rgba(37,99,235,0.3)}.a-btn-secondary{display:inline-flex;align-items:center;gap:.5rem;padding:10px 24px;border-radius:10px;background:#f1f5f9;color:#475569;font-family:"Syne",sans-serif;font-weight:600;font-size:.9rem;border:none;cursor:pointer;transition:all .2s}.a-btn-secondary:hover{background:#e2e8f0}.form-group{margin-bottom:1.5rem}.form-group label{display:block;font-family:"Syne",sans-serif;font-weight:600;font-size:.85rem;color:#334155;margin-bottom:.5rem}.form-row{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin-bottom:1.5rem}.form-col label{display:block;font-family:"Syne",sans-serif;font-weight:600;font-size:.85rem;color:#334155;margin-bottom:.5rem}.form-actions{display:flex;gap:1rem;margin-top:2rem}.a-input{width:100%;padding:12px 16px;border:1px solid #e2e8f0;border-radius:10px;font-family:"Lora",serif;font-size:.9rem;background:#fff;transition:all .3s}.a-input:focus{outline:none;border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,0.1)}textarea.a-input{resize:vertical}.img-upload{cursor:pointer}.img-preview{width:100%;height:160px;border:2px dashed #e2e8f0;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.5rem;color:#94a3b8;font-family:"DM Mono",monospace;font-size:.82rem;transition:all .3s;overflow:hidden}.img-preview:hover{border-color:#2563eb;color:#2563eb}.img-preview img{width:100%;height:100%;object-fit:cover}.img-preview i{font-size:1.5rem}.img-sm{height:100px}.opt-row{display:flex;gap:1rem;align-items:center;margin-bottom:.75rem}.opt-row .a-input{flex:1}.opt-votes{font-family:"DM Mono",monospace;font-size:.82rem;color:#94a3b8;min-width:60px}.quick-actions{display:flex;flex-wrap:wrap;gap:.75rem}.qa-btn{display:inline-flex;align-items:center;gap:.5rem;padding:10px 20px;border-radius:10px;background:#f1f5f9;color:#475569;font-family:"Syne",sans-serif;font-size:.85rem;font-weight:500;transition:all .2s}.qa-btn:hover{background:#e2e8f0;color:#2563eb}.ql-toolbar.ql-snow{border:1px solid #e2e8f0!important;border-radius:10px 10px 0 0!important;background:#f8fafc}.ql-container.ql-snow{border:1px solid #e2e8f0!important;border-radius:0 0 10px 10px!important;font-family:"Lora",serif!important;font-size:1rem!important;min-height:300px}.ql-editor{min-height:300px}.ql-editor h1,.ql-editor h2,.ql-editor h3{font-family:"Syne",sans-serif!important}@media(max-width:768px){.a-sidebar{display:none}.a-main{margin-left:0}.form-row{grid-template-columns:1fr}}';
}
