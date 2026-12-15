const { html, raw } = require('./html');
const cfg = require('./config');

const CSS = `
@font-face{font-family:"Archivo";src:url(/static/archivo-wdth.woff2) format("woff2");font-weight:100 900;font-stretch:62% 125%;font-display:swap}
:root{--y:#F7F472;--k:#141414;--coral:#FF6B4A;--bg:#F7F6EF;--card:#fff;--ink:#141414;--muted:#5d5d55;--line:#E4E2D3;--ok:#1E7B4A;--bad:#B3261E;--warn:#8A5A00}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:15.5px/1.55 "Archivo",system-ui,-apple-system,Segoe UI,sans-serif}
a{color:inherit}
h1,h2,h3{font-stretch:112%;font-weight:800;letter-spacing:-.015em;line-height:1.15;margin:0}
h1{font-size:clamp(24px,3vw,32px)}h2{font-size:19px}h3{font-size:16px}
.shell{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}
.side{background:var(--k);color:#E9E8DD;padding:22px 14px;display:flex;flex-direction:column;gap:4px;position:sticky;top:0;height:100vh}
.side .logo{display:flex;align-items:center;gap:10px;padding:4px 10px 22px;text-decoration:none}
.side .logo img{height:30px;width:auto}
.side .role{font-size:12px;color:var(--y);font-weight:700;padding:0 10px 10px}
.side a.nav{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;text-decoration:none;font-weight:600;color:#D7D6CB}
.side a.nav:hover{background:#222}
.side a.nav.on{background:var(--y);color:var(--k)}
.side .grow{flex:1}
.side .navs{display:flex;flex-direction:column;gap:4px}
.gmain{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}
.side form button{width:100%;text-align:left;background:none;border:0;color:#A9A89C;font:inherit;padding:10px 12px;cursor:pointer;border-radius:10px}
.side form button:hover{background:#222;color:#fff}
.move-form{display:flex;gap:6px;align-items:center;flex-wrap:nowrap}
.move-form select{width:auto;min-width:170px;min-height:34px;padding:4px 8px;font-size:13px}
.side-foot{display:flex;flex-direction:column;gap:4px}
.cog{position:relative}
.cog summary{list-style:none;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;cursor:pointer;font-weight:600;color:#D7D6CB}
.cog summary::-webkit-details-marker{display:none}
.cog summary:hover,.cog[open] summary{background:#222;color:#fff}
.cog.on summary{color:var(--y)}
.cog svg{width:20px;height:20px;flex:none}
.cog-menu{position:absolute;left:0;right:0;bottom:calc(100% + 6px);background:#1C1C1C;border:1px solid #333;border-radius:12px;padding:6px;display:flex;flex-direction:column;gap:2px;box-shadow:0 12px 30px rgba(0,0,0,.45);z-index:40}
.main{padding:28px clamp(16px,3vw,40px) 60px;width:100%}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;margin-bottom:22px}
.sub{color:var(--muted);margin-top:4px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;margin-bottom:18px}
.card>h2{margin-bottom:12px}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.stat{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}
.stat .l{font-size:13px;color:var(--muted);font-weight:600}
.stat .v{font-size:30px;font-weight:800;font-stretch:115%;letter-spacing:-.02em;margin-top:4px;white-space:nowrap}
.stat .d{font-size:13px;margin-top:2px;font-weight:600}
.up{color:var(--ok)}.down{color:var(--bad)}.flat{color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:14.5px}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
th{font-size:12.5px;color:var(--muted);font-weight:700}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr:last-child td{border-bottom:0}
.scroll{overflow-x:auto}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;padding:3px 10px;border-radius:999px;background:#EEEDE4;white-space:nowrap}
.badge::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.b-ok{background:#E3F3E9;color:var(--ok)}.b-bad{background:#FBE4E1;color:var(--bad)}.b-warn{background:#FFF1D6;color:var(--warn)}.b-mute{color:var(--muted)}
.btn[hidden]{display:none!important}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 18px;border-radius:999px;border:2px solid var(--k);background:var(--k);color:var(--y);font:700 14.5px/1 "Archivo",sans-serif;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn:hover{filter:brightness(1.15)}
.btn.ghost{background:transparent;color:var(--k)}.btn.ghost:hover{background:var(--k);color:var(--y)}
.btn.y{background:var(--y);border-color:var(--y);color:var(--k)}
.btn.danger{background:var(--bad);border-color:var(--bad);color:#fff}
.btn.sm{min-height:34px;padding:0 12px;font-size:13px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
label{display:block;font-weight:700;font-size:14px;margin-bottom:6px}
.hint{font-weight:400;color:var(--muted);font-size:13px}
input:not([type]),input[type=text],input[type=email],input[type=password],input[type=url],input[type=number],input[type=tel],input[type=search],select,textarea{width:100%;font:15px/1.4 "Archivo",sans-serif;padding:10px 12px;min-height:44px;border:1.5px solid #D6D4C4;border-radius:10px;background:#FCFCF8;color:var(--ink)}
textarea{min-height:90px;resize:vertical}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--k);box-shadow:0 0 0 3px rgba(247,244,114,.9)}
.f{margin-bottom:14px}
.fgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}
.full{grid-column:1/-1}
.check{display:flex;gap:10px;align-items:flex-start;font-weight:500}
.picker input[type=search]{margin-bottom:8px}
.pick-list{max-height:240px;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:6px 10px;background:#FCFCF8}
.pick{padding:7px 0;border-bottom:1px solid var(--line);margin:0}.pick:last-of-type{border-bottom:0}
.suggest{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;background:#FFFBD6;border:1px solid #EEE7A8;margin-bottom:14px}
.acc-pick{margin-top:14px}.acc-pick[hidden]{display:none}.acc-pick .lbl{font-weight:700;font-size:14px;display:block;margin-bottom:8px}.acc-opts{display:flex;flex-wrap:wrap;gap:8px}
.acc-opt{display:flex;align-items:center;gap:10px;padding:8px 14px 8px 8px;border:2px solid var(--line);border-radius:12px;background:var(--card);font:inherit;font-size:14px;font-weight:700;text-align:left;line-height:1.25;cursor:pointer}.acc-opt .hint{font-weight:500;font-size:12px}.acc-opt:hover{border-color:#B9B7A6}.acc-opt[aria-pressed=true]{border-color:var(--k);box-shadow:0 0 0 2px var(--y)}.acc-opt .sw-dot{width:32px;height:32px;flex:0 0 32px}
.suggest .sws{display:inline-flex;gap:6px}.sw-dot{width:26px;height:26px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.15);display:inline-block}
.logo-preview .sw-dot{width:16px;height:16px;vertical-align:middle;margin-left:3px}
.themes{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.lays{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}@media(max-width:560px){.lays{grid-template-columns:1fr}.lay{flex-direction:row!important;align-items:center}.lay-pic{flex:0 0 92px}}
.lay{display:flex;flex-direction:column;gap:8px;padding:10px;border:2px solid var(--line);border-radius:14px;cursor:pointer;font-weight:500;margin:0;position:relative}
.lay:has(input:checked){border-color:var(--k);box-shadow:0 0 0 3px rgba(247,244,114,.9)}.lay input{position:absolute;opacity:0;width:1px;height:1px}.lay input:focus-visible+.lay-pic{outline:3px solid var(--coral);outline-offset:2px}
.lay-pic{display:block;height:96px;border-radius:10px;background:#F3F2EA;border:1px solid rgba(0,0,0,.08);position:relative;overflow:hidden}.lay-pic>*{position:absolute;display:block}
.lay-pic b{height:7px;border-radius:4px;background:#141414}.lay-pic u{height:5px;border-radius:3px;background:#C9C7BA}
.lay-classic i{left:0;right:0;top:0;height:30px;background:#3A3A36}.lay-classic em{width:30px;height:30px;border-radius:50%;background:#B9B6A6;border:3px solid #F3F2EA;left:calc(50% - 18px);top:13px}.lay-classic b{left:30%;right:30%;top:54px}.lay-classic u{left:22%;right:22%;top:68px}.lay-classic u+u{left:32%;right:32%;top:79px}
.lay-photo i{left:0;right:0;top:0;height:54px;background:linear-gradient(160deg,#B9B6A6,#7E7B6E)}.lay-photo em{display:none}.lay-photo b{left:12px;width:48%;top:64px}.lay-photo u{left:12px;width:62%;top:77px}.lay-photo u+u{width:40%;top:86px}
.lay-compact i{left:0;right:0;top:0;height:5px;background:#3A3A36}.lay-compact em{left:12px;top:18px;width:30px;height:30px;border-radius:9px;background:#B9B6A6}.lay-compact b{left:50px;right:20%;top:23px}.lay-compact u{left:50px;right:36%;top:36px}.lay-compact u+u{left:12px;right:12px;top:66px}
.media2{display:grid;grid-template-columns:1fr;gap:12px}.media2 .logo-row{margin-bottom:0;grid-column:auto}
.theme{display:flex;flex-direction:column;gap:8px;padding:10px;border:2px solid var(--line);border-radius:14px;cursor:pointer;font-weight:500;margin:0}
.theme:has(input:checked){border-color:var(--k);box-shadow:0 0 0 3px rgba(247,244,114,.9)}
.theme input{position:absolute;opacity:0;width:1px;height:1px}
.theme input:focus-visible+.sw{outline:3px solid var(--coral);outline-offset:2px}
.theme .sw{display:block;height:74px;border-radius:10px;overflow:hidden;position:relative;border:1px solid rgba(0,0,0,.08)}
.theme .sw i{display:block;height:30px}
.theme .sw b{position:absolute;left:12px;right:12px;top:20px;bottom:8px;border-radius:7px;border:1px solid;padding:7px;display:grid;gap:5px}
.theme .sw u{display:block;height:9px;border-radius:4px;border:1.5px solid transparent}
.check input{width:18px;height:18px;margin-top:2px;accent-color:#141414}
.livecheck{display:flex;gap:20px;align-items:center;border:2px solid var(--k);box-shadow:0 0 0 3px var(--y)}.livecheck h2{margin:0 0 6px}.livecheck p{margin:0 0 8px}.lc-qr{flex:0 0 150px;background:#fff;padding:8px;border-radius:12px;border:1px solid var(--line)}.lc-qr svg{display:block;width:100%;height:auto}
@media(max-width:600px){.livecheck{flex-direction:column;align-items:flex-start}.lc-qr{flex-basis:auto;width:160px}}
.draftbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.draftbar span{flex:1 1 220px}
.flash{padding:12px 16px;border-radius:12px;margin-bottom:18px;font-weight:600}
.flash.ok{background:#E3F3E9;color:#14502F}.flash.err{background:#FBE4E1;color:#7A1C12}.flash.warn{background:#FFF1D6;color:#5a3d00}
.empty{padding:28px;text-align:center;color:var(--muted)}
.nbadge{margin-left:auto;min-width:22px;height:22px;padding:0 7px;border-radius:999px;background:var(--coral);color:#fff;font-size:12px;font-weight:800;display:inline-grid;place-items:center}.side a.nav.on .nbadge{background:var(--k);color:var(--y)}
.newresp{display:block;text-decoration:none}.newresp u{margin-left:4px}
.resps{display:grid;gap:14px}.resp.new{border-color:var(--k);box-shadow:inset 4px 0 0 var(--coral)}
.resp-h{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:flex-start;margin-bottom:12px}.resp-acts{gap:8px}
.new-b{background:#FFE3DB;color:#8A2A12}.btn.ghost.resp-del{color:#A12A1A;border-color:#E3B9B9}
.resp-a{margin:0;display:grid;gap:0}.resp-a>div{display:grid;grid-template-columns:minmax(120px,30%) 1fr;gap:14px;padding:10px 0;border-top:1px solid var(--line)}
.resp-a dt{color:var(--muted);font-weight:600}.resp-a dd{margin:0;overflow-wrap:anywhere}.resp-a .ans{white-space:pre-line}
@media(max-width:600px){.resp-a>div{grid-template-columns:1fr;gap:2px}}
.ff-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:10px}.ff-grid .f,.ffq .ff-opts{margin-bottom:10px}.ffq select{width:100%}.ff-req{margin:0 0 12px}
@media(max-width:600px){.ff-grid{grid-template-columns:1fr;gap:0}}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13.5px}
.copy{display:flex;gap:8px}.copy input{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px}
.chart{width:100%;height:auto;display:block}
.chart-sm{display:none}
@media(max-width:600px){.chart-lg{display:none}.chart-sm{display:block}}
.tiles{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:18px}
a.tile{display:block;text-decoration:none;color:inherit;transition:border-color .15s,box-shadow .15s}
a.tile:hover{border-color:#C9C7B8}a.tile.on{border-color:var(--k);box-shadow:inset 0 0 0 1px var(--k)}
.tabs a b,.chip b{font-weight:800;opacity:.6;margin-left:4px}
.stockgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
.stockitem{border:1px solid var(--line);border-radius:12px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;font-weight:600}
.stockitem.down{border-color:#E8B4AC;background:#FDF3F1}
.bulkbar{position:sticky;top:0;z-index:5;background:var(--card);padding:10px 0;border-bottom:1px solid var(--line);margin-bottom:10px}
.bulkbar select,.bulkbar input{width:auto;min-width:160px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px;align-items:center}
.chip{padding:7px 13px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px;background:#EEEDE4;color:inherit}
.chip.on{background:var(--k);color:var(--y)}.chipsep{width:1px;height:22px;background:var(--line);margin:0 4px}
details.box{border:1px solid var(--line);border-radius:14px;padding:12px 16px;margin-bottom:18px;background:var(--card)}
details.box>summary{cursor:pointer;font-weight:700}
.guide-hero{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;background:var(--y);border-color:var(--y)}
.guide-hero .hint{color:#3a3a30}
.guide-group{margin:22px 0 10px;font-size:16px}
.guide-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
a.guide-card{display:flex;flex-direction:column;gap:6px;text-decoration:none;color:inherit;margin:0;transition:border-color .15s,transform .15s}
a.guide-card:hover{border-color:var(--k);transform:translateY(-2px)}
.guide-meta{font-size:12px;font-weight:700;color:var(--muted);margin-top:auto}
ol.steps{list-style:none;counter-reset:s;padding:0;margin:0}
ol.steps li{counter-increment:s;display:flex;gap:14px;padding:14px 0;border-bottom:1px solid var(--line)}
ol.steps li:last-child{border-bottom:0}
ol.steps li::before{content:counter(s);flex:0 0 32px;height:32px;border-radius:50%;background:var(--k);color:var(--y);display:grid;place-items:center;font-weight:800}
ol.steps p{margin:4px 0 8px;color:var(--muted)}
.identify{text-align:center;padding:34px 20px}
.pulse{width:64px;height:64px;margin:0 auto 14px;position:relative}
.pulse span,.pulse::after{position:absolute;inset:0;border-radius:50%;background:var(--y)}
.pulse::after{content:"";animation:wtpulse 1.6s ease-out infinite}
@keyframes wtpulse{from{transform:scale(1);opacity:.7}to{transform:scale(2.2);opacity:0}}
@media(prefers-reduced-motion:reduce){.pulse::after{animation:none}}
.identify-list{display:grid;gap:10px;max-width:560px;margin:18px auto 0;text-align:left}
.identify-hit{display:flex;justify-content:space-between;align-items:center;gap:12px;border:1px solid var(--line);border-radius:14px;padding:14px 16px;text-decoration:none;color:inherit}
.identify-hit.new{border-color:var(--k);box-shadow:0 0 0 3px var(--y)}
.identify-hit .code{font-size:22px;font-weight:800;letter-spacing:.04em}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:inherit!important;font:inherit!important}
.period{padding:16px 18px}
.period-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.period-top h2{margin-top:2px}
.period .chips{margin-bottom:0}
.period-pick{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.period-pick form{margin:0}.period-pick select{width:auto;min-width:180px}
.period-custom summary{cursor:pointer;font-weight:600;font-size:14px;padding:8px 0}
.period-custom form{gap:8px;margin-top:6px}.period-custom label{font-size:13px;font-weight:600;display:flex;flex-direction:column;gap:4px}
.period-custom input{width:auto}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media(max-width:600px){.period-pick form{flex:1 1 40%;min-width:0}.period-pick select{min-width:0;width:100%}.period-custom{flex:1 1 100%}.period-custom form>*{flex:1 1 45%}}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px}
.tabs a{padding:8px 14px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px;background:#EEEDE4}
.tabs a.on{background:var(--k);color:var(--y)}
details.box{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px;background:#FCFCF8}
details.box summary{cursor:pointer;font-weight:700}
.auth{min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--y)}
.auth .panel{background:#fff;border-radius:22px;padding:32px;width:100%;max-width:420px;box-shadow:0 30px 60px -30px rgba(0,0,0,.4)}
.auth .panel img{height:40px;margin-bottom:18px}
.auth .home{display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:14px;text-decoration:none;color:#141414;padding:8px 14px 8px 10px;border-radius:999px;background:rgba(0,0,0,.07);margin-bottom:16px}
.auth .home:hover{background:#141414;color:#F7F472}
.auth .wrapper{width:100%;max-width:420px}
.auth h1{margin-bottom:6px}
.auth .btn{width:100%;margin-top:6px}
.auth p.alt{text-align:center;margin-top:16px;color:var(--muted);font-size:14px}
:focus-visible{outline:3px solid var(--coral);outline-offset:2px}
.menu-btn{display:none}
.went-g{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin:12px 0 6px}
.went-r{display:grid;grid-template-columns:minmax(96px,150px) 1fr 48px;gap:10px;align-items:center;margin:6px 0;font-size:14px}
.went-r svg{width:14px;height:14px;vertical-align:-2px;margin-right:6px}
.went-r .bar{background:#EEEDE4;border-radius:6px;height:12px;overflow:hidden}.went-r .bar i{display:block;height:100%;border-radius:6px}
.went-r b{text-align:right}
/* chart tooltips */
.chart rect.hit{cursor:pointer;outline:none}.chart rect.hit:hover,.chart rect.hit:focus,.chart rect.hit.on{fill:rgba(20,20,20,.06)}
.ctip{position:fixed;z-index:60;max-width:300px;background:#141414;color:#F4F3EA;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.45;box-shadow:0 8px 24px rgba(0,0,0,.22);pointer-events:none}
.ctip b{color:#F7F472;display:block;margin-bottom:2px}.ctip span{display:block;color:#D7D6CB}
/* portal UX */
.statgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:18px}
.only-sm{display:none}
.tagrow{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--line);text-decoration:none;color:inherit}
.tagrow:last-child{border-bottom:0}.tagrow b{display:block}.tagrow .nums{text-align:right;white-space:nowrap;font-size:14px}.tagrow .nums b{font-size:17px;display:inline}
.welcome{background:var(--k);color:#fff;border-color:var(--k)}.welcome h2{color:var(--y);font-size:22px}.welcome p{color:#D7D6CB;margin:6px 0 14px}
.setup h2{font-size:22px}.setup>.hint{margin:4px 0 14px}
.setup-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.setup-steps li{display:flex;gap:14px;align-items:flex-start;padding:12px;border-radius:12px}
.setup-steps li.now{background:#FBFAE3;border:2px solid var(--k)}
.setup-steps li.done b,.setup-steps li:not(.now):not(.done) b{color:var(--muted)}
.setup-steps .dot{flex:0 0 30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:14px;border:2px solid var(--line);color:var(--muted);background:var(--card)}
.setup-steps li.now .dot{background:var(--k);border-color:var(--k);color:var(--y)}
.setup-steps li.done .dot{background:var(--ok);border-color:var(--ok);color:#fff}
.setup-steps p{margin:4px 0 10px}
.gfind{background:#FBFAF2;border:1px dashed #D6D4C4;border-radius:12px;padding:12px}.gfind .lbl{font-weight:700;font-size:14px;display:block;margin-bottom:8px}.gfind-row{display:flex;gap:8px}.gfind-row input{flex:1;min-width:0}
.gfind-res:empty{display:none}.gfind-res{margin-top:10px;display:flex;flex-direction:column;gap:6px}.gfind-hit{display:block;width:100%;text-align:left;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);font:inherit;font-size:14px;cursor:pointer}.gfind-hit:hover{border-color:var(--k)}.gfind-hit b{display:block}.gstars{display:inline-block;font-size:16px;letter-spacing:1px;line-height:1;vertical-align:-1px;background:linear-gradient(90deg,#E2A400 var(--p),#D6D3C4 var(--p));-webkit-background-clip:text;background-clip:text;color:transparent}.rv-live{white-space:nowrap}
.gfind-msg{font-size:14px;margin:0}.gfind-count{margin-top:6px;padding:8px 10px;border-radius:10px;background:#E3F3E9;color:#14502F}
.btypes{margin:0 0 18px}.btypes .lbl{font-weight:700;font-size:15px;display:block;margin-bottom:10px}.bt-list{display:flex;flex-wrap:wrap;gap:8px}
.bt{position:relative;cursor:pointer;margin:0}.bt input{position:absolute;opacity:0;pointer-events:none}.bt span{display:inline-block;padding:9px 14px;border:2px solid var(--line);border-radius:999px;background:var(--card);font-weight:600;font-size:14.5px}
.bt input:checked+span{border-color:var(--k);background:var(--y)}.bt input:focus-visible+span{outline:2px solid var(--k);outline-offset:2px}
.ptype.rec{border-color:var(--k);box-shadow:0 0 0 3px var(--y)}.ptype .best{display:inline-block;align-self:flex-start;font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;background:var(--k);color:var(--y)}.ptype .best[hidden]{display:none}
.ptype-skip{margin:18px 0 0;font-size:14.5px}.skipbtn{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--k);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.ptypes{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.ptype{display:flex;flex-direction:column;gap:12px;text-align:left;font:inherit;color:inherit;background:var(--card);border:2px solid var(--line);border-radius:16px;padding:16px;cursor:pointer;transition:border-color .15s,transform .15s}
.ptype:hover,.ptype:focus-visible{border-color:var(--k);transform:translateY(-2px)}
.ptype>span:last-child{display:flex;flex-direction:column;gap:4px}.ptype b{font-size:16px}
.sketch{display:flex;flex-direction:column;align-items:center;gap:6px;height:150px;padding:0 0 10px;border-radius:14px;background:#F2F0E4;overflow:hidden}
.sketch i{display:block;font-style:normal}
.sk-hero{width:100%;height:42px;background:var(--y);margin-bottom:4px}
.sk-stars{color:#E2B100;font-size:13px;letter-spacing:2px}
.sk-btn{width:70%;height:16px;border-radius:8px;background:var(--k)}.sk-btn.alt{background:#fff;border:2px solid var(--k)}
.sk-face{width:40px;height:40px;border-radius:50%;background:var(--y);border:2px solid var(--k);margin-top:16px}
.sk-line{width:60%;height:8px;border-radius:4px;background:#CFCCBC}.sk-line.short{width:40%}
.sk-box{width:78%;height:20px;border-radius:7px;background:#fff;border:1px solid #DDDACB}
.sk-arrow{font-size:40px;font-weight:800;margin-top:26px;line-height:1}
@media (max-width:600px){.ptypes{grid-template-columns:1fr 1fr;gap:10px}.ptype{padding:10px;gap:8px;border-radius:14px}.sketch{height:96px;gap:4px}.sk-hero{height:26px}.sk-btn{height:11px}.sk-box{height:13px}.sk-face{width:28px;height:28px;margin-top:8px}.sk-arrow{font-size:28px;margin-top:16px}.ptype b{font-size:15px}.ptype .hint{font-size:12.5px}}
.xb-h{display:block;font-weight:700;font-size:14px;margin-bottom:8px}.xbs{margin-bottom:0;counter-reset:xb}
.xbi{counter-increment:xb;border:1px solid var(--line);border-radius:14px;padding:10px 12px 0;margin-bottom:10px;background:var(--card)}.xbi-top{display:flex;align-items:center;gap:8px;margin-bottom:6px}.xbi-n{flex:1;font-weight:700;font-size:13.5px}.xbi-n::after{content:' ' counter(xb)}
.xbi-x{width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:var(--card);font-size:20px;line-height:1;cursor:pointer;color:inherit}.xbi-x:hover{background:#F3E2E2;border-color:#E3B9B9}
.socs{display:grid;gap:8px;margin-top:12px}
.soc-f{display:grid;grid-template-columns:34px 1fr auto 34px;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--line);border-radius:12px;background:var(--card)}.soc-f[hidden]{display:none}
.soc-ic{width:34px;height:34px;border-radius:50%;display:grid;place-items:center}.soc-ic svg{width:18px;height:18px}
.soc-main{display:flex;flex-direction:column;min-width:0}.soc-main label{font-size:12.5px;font-weight:700;color:var(--muted);margin:0 0 2px}.soc-main input{border:0;padding:2px 0;background:transparent;min-height:0;box-shadow:none;border-radius:0}.soc-main input:focus{outline:none}.soc-f:focus-within{border-color:var(--ink)}
.soc-show{display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:13px;color:var(--muted);cursor:pointer;white-space:nowrap}
.soc-f:has(.soc-show input:not(:checked)) .soc-main input{opacity:.5;text-decoration:line-through}.soc-f:has(.soc-show input:not(:checked)) .soc-ic{filter:grayscale(1);opacity:.5}
.soc-x{width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:var(--card);font-size:20px;line-height:1;cursor:pointer;color:var(--muted)}.soc-x:hover{border-color:var(--ink);color:var(--ink)}
.soc-add{margin-top:10px}.soc-add select{width:auto;min-width:220px;font-weight:700;cursor:pointer}.soc-add[hidden]{display:none}.soc-tip{margin:10px 0 0}
@media(max-width:520px){.soc-f{grid-template-columns:30px 1fr 34px;row-gap:4px}.soc-ic{width:30px;height:30px}.soc-show{grid-column:2;grid-row:2}.soc-x{grid-column:3;grid-row:1}}
.wz-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px}
.wz-prog{flex:1;list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px;min-width:0}.wz-prog li{border-radius:999px;border:1px solid var(--line);color:var(--muted);flex:0 0 auto}.wz-prog li button{font:inherit;font-size:13px;font-weight:600;color:inherit;background:none;border:0;padding:6px 12px;cursor:pointer;border-radius:999px;white-space:nowrap}.wz-prog li:not(.now):hover{border-color:var(--ink);color:var(--ink)}
.wz-prog li.now{background:var(--k);border-color:var(--k);color:var(--y)}.wz-prog li.done{background:#E7F2EA;border-color:#BFDCC8;color:var(--ok)}

.wz-h{font-size:22px;margin:0 0 4px}.wz-hint{margin:0 0 16px}
form.wz .savebar,form.wz .ed-h{display:none}form:not(.wz) .wz-hint{display:none}form:not(.wz) .wz-h{font-size:18px;margin:18px 0 10px}
form.wz .wz-step details.box{background:var(--card)}
.wz-nav{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px;padding-top:16px;border-top:1px solid var(--line)}form:not(.wz) .wz-nav{display:none}
.wz-nav [data-wz-next],.wz-nav [data-wz-save]{margin-left:auto}.wz-nav [hidden],.wz-step[hidden]{display:none!important}
.wz-prog li button::before{content:attr(data-k)}form[data-mode=edit] .wz-prog li button::before{content:none}
form.wz[data-mode=setup] .wz-name{display:none}form[data-mode=edit] .wz-nav [data-wz-next]{margin-left:0}form[data-mode=edit] .wz-nav [data-wz-save]{margin-left:auto}
@media (max-width:900px){.wz-top{flex-direction:column-reverse;gap:8px}.wz-prog{flex-wrap:nowrap;overflow-x:auto;width:100%;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:2px}.wz-prog::-webkit-scrollbar{display:none}.wz-prog li button::before{content:none}.wz-top .wz-exit{align-self:flex-end}}
.wz-bar{height:6px;border-radius:99px;background:var(--line);overflow:hidden;margin:-6px 0 18px}.wz-bar i{display:block;height:100%;width:0;background:var(--k);border-radius:99px;transition:width .3s}
.wz-exit{display:none}
/* While a new page is being set up, keep the screen to the steps. */
body:has(form.wz[data-mode=setup]) .edcol>details.box,body:has(form.wz[data-mode=setup]) .del-link{display:none}
@media(max-width:900px){
  body:has(form.wz[data-mode=setup]) .top .row{display:none}body:has(form.wz) .top{margin-bottom:10px}body:has(form.wz) .top h1{font-size:22px}
  form[data-mode=edit] .wz-nav [data-wz-back],form[data-mode=edit] .wz-nav [data-wz-next]{display:none!important}
  form.wz .wz-nav{position:sticky;bottom:0;z-index:7;flex-wrap:nowrap;align-items:center;gap:8px;margin:18px -20px -20px;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--card);border-top:1px solid var(--line);border-radius:0 0 16px 16px;box-shadow:0 -10px 24px -18px rgba(0,0,0,.35)}
  form.wz .wz-nav .btn{min-height:48px;padding-left:16px;padding-right:16px;white-space:nowrap}
  form.wz .wz-nav [data-wz-next],form.wz .wz-nav [data-wz-save]{flex:1;margin-left:0;order:3}form.wz .wz-nav [data-seg]{order:2}form.wz .wz-nav [data-wz-back]{order:1}
  .wz-exit{display:inline;flex:0 0 auto;font-size:13px;white-space:nowrap;color:var(--muted);padding-top:5px}
}
.logo-row[data-kind] .logo-thumb{border-radius:50%}.logo-row[data-kind] .logo-thumb img{width:100%;height:100%;object-fit:cover;max-width:none;max-height:none}
.howto{margin:-6px 0 14px;font-size:14px}.howto summary{cursor:pointer;font-weight:600;text-decoration:underline;text-underline-offset:3px;width:max-content;max-width:100%}
.howto ol{margin:10px 0 6px;padding-left:20px}.howto li{margin:4px 0}.howto[open]{background:#FBFAE3;border-radius:12px;padding:10px 14px}
.del-link{margin:4px 2px 0}.linkbtn{background:none;border:0;padding:6px 0;font:inherit;font-size:14px;color:var(--bad);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.welcome ol{margin:14px 0 0;padding-left:20px;color:#D7D6CB}.welcome ol li{margin:4px 0}.welcome .btn{background:var(--y);color:var(--k)}
.welcome .btn.ghost{background:none;color:#fff;border-color:#fff}
.tagstats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
details.box>summary{cursor:pointer}
input[type=file]{font:inherit;font-size:14px;max-width:100%}
input[type=file]::file-selector-button{font:inherit;font-weight:700;font-size:14px;padding:9px 16px;margin-right:10px;border-radius:999px;border:2px solid var(--k);background:#fff;color:var(--k);cursor:pointer}
input[type=color]{width:64px!important;height:44px;padding:3px!important;border-radius:10px;cursor:pointer}
.savebar{display:flex;gap:10px;align-items:center;margin-top:8px}
.mb-top{display:flex;justify-content:flex-end;margin:-4px 0 6px}
.mb-sec{border:1px solid var(--line);border-radius:14px;margin-bottom:8px;background:var(--card);overflow:hidden}
.mb input[type=text]{min-height:36px;padding:6px 9px;font-size:15px}
.mb-sh{display:flex;gap:2px;align-items:center;padding:5px 6px;background:#FBFAF2;border-bottom:1px solid var(--line)}.mb-sec.shut .mb-sh{border-bottom:0}
.mb .mb-h{font-weight:800;font-size:15.5px;background:transparent;border-color:transparent}.mb .mb-h:hover{border-color:#D6D4C4}.mb .mb-h:focus{background:#fff;border-color:#D6D4C4}
.mb-tg,.mb-ib,.mb-x,.mb-d{flex:0 0 32px;width:32px;height:32px;border-radius:9px;border:1px solid transparent;background:none;font-size:15px;line-height:1;cursor:pointer;color:inherit;font-weight:700;padding:0}
.mb-tg{transition:transform .15s}.mb-sec.shut .mb-tg{transform:rotate(-90deg)}
.mb-ct{flex:0 0 auto;border:0;background:none;font:inherit;font-size:13px;color:var(--muted);white-space:nowrap;padding:0 6px;cursor:pointer}
.mb-tg:hover,.mb-ib:hover:not(:disabled),.mb-d:hover{background:var(--y);border-color:var(--k)}.mb-ib:disabled{opacity:.25;cursor:default}
.mb-x{font-size:18px;color:var(--muted)}.mb-x:hover{background:#F3E2E2;border-color:#E3B9B9;color:#B3261E}
.mb-d{font-family:Georgia,serif;font-style:italic;font-size:15px;color:var(--muted)}.mb-d.on{background:var(--y);color:var(--k)}
.mb-body{padding:2px 6px 6px 10px}.mb-sec.shut .mb-body{display:none}
.mb-it{display:grid;grid-template-columns:24px minmax(0,1fr) 84px 32px 32px;gap:2px 4px;align-items:center;padding:2px 0;border-bottom:1px solid #EFEDE2}
.mb .mb-it input{border-color:transparent;background:transparent}.mb .mb-it input:hover{border-color:#E4E2D3}.mb .mb-it input:focus{border-color:#D6D4C4;background:#fff}
.mb .mb-n{font-weight:600}.mb .mb-p{text-align:right}
[data-wz-first][hidden]{display:none!important}
.mb-g{width:24px;height:32px;border:0;background:none;padding:0;color:var(--muted);font-size:17px;line-height:1;cursor:grab;touch-action:none;border-radius:6px;-webkit-user-select:none;user-select:none}.mb-g:hover,.mb-g:focus-visible{color:var(--k);background:#F1EFE4}
.mb-it.drag{background:#FFFDE0;box-shadow:0 4px 14px rgba(0,0,0,.12);border-radius:8px;position:relative;z-index:2}.mb-it.drag .mb-g{cursor:grabbing}.mb.dragging{-webkit-user-select:none;user-select:none}
.mb-more{grid-column:2/-1;display:grid;grid-template-columns:minmax(0,1fr) 120px;gap:4px;padding:0 0 4px 12px}.mb .mb-more input{font-size:13.5px;min-height:32px;color:var(--muted)}
.mb-more[hidden],.mb-top[hidden]{display:none}
.mb-add{background:none;border:0;padding:8px 4px 2px;font:inherit;font-weight:700;font-size:14px;color:var(--k);cursor:pointer}.mb-add:hover{text-decoration:underline}
.mb-link{background:none;border:0;padding:0 2px;color:var(--muted);font:inherit;font-size:13px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}.mb-link:hover{color:var(--k)}
.mb-addsec{margin-top:4px}
.mb-adds{display:flex;flex-wrap:wrap;gap:4px 18px}.mb-add2{color:var(--muted)}
.mb-it.mb-sub{grid-template-columns:24px minmax(0,1fr) 32px;padding-top:8px;border-bottom:2px solid #E4E2D3}
.mb .mb-s{font-size:12.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--muted)}.mb .mb-s::placeholder{text-transform:none;letter-spacing:0;font-weight:600}
@media(max-width:560px){.mb-it{grid-template-columns:22px minmax(0,1fr) 62px 30px 30px}.mb-it.mb-sub{grid-template-columns:22px minmax(0,1fr) 30px}.mb-more{grid-template-columns:minmax(0,1fr) 84px;padding-left:0}.mb-tg,.mb-ib,.mb-x{flex-basis:30px;width:30px}.mb-ct{padding:0 3px;font-size:12px}}
.rep{margin-bottom:18px}.rep-add{margin-top:4px}
.rep-item>summary{display:flex;align-items:center;gap:10px}.rep-item>summary .rep-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rep-move{display:inline-flex;gap:6px}.rep-move button{width:34px;height:34px;border-radius:10px;border:1px solid var(--line);background:var(--card);font-size:17px;line-height:1;cursor:pointer;color:inherit;font-weight:700}.rep-move button:hover:not(:disabled){background:var(--y);border-color:var(--k)}.rep-move button:disabled{opacity:.35;cursor:default}
.choice{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}.choice label{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:999px;padding:7px 14px;font-weight:600;cursor:pointer;background:var(--card)}.choice label:has(input:checked){border-color:var(--k);background:var(--y)}
.rep-row{position:relative;padding-right:44px;align-items:end;border-bottom:1px solid var(--line);margin-bottom:12px}
.rep-x{position:absolute;right:0;bottom:14px;width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:var(--card);font-size:20px;line-height:1;cursor:pointer;color:inherit}
.rep-x:hover{background:#F3E2E2;border-color:#E3B9B9}
.ed-h{margin:14px 0 2px}
.newpage{padding:14px 18px}.newpage .lbl{font-weight:700;font-size:14px;margin:0}.newpage form{align-items:center}.newpage select{flex:1 1 220px;width:auto;min-width:0;max-width:360px}
.statnote{margin:-6px 2px 18px;font-size:13px}
.logo-row{display:flex;gap:14px;align-items:flex-start;padding:14px;border:2px dashed var(--line);border-radius:14px;background:#FBFAF5;margin-bottom:16px}.logo-thumb{flex:0 0 64px;height:64px;border-radius:14px;background:#fff;border:1px solid var(--line);display:grid;place-items:center;overflow:hidden;color:var(--muted);font-size:28px}.logo-thumb img{max-width:100%;max-height:100%;object-fit:contain}.logo-txt p{margin:2px 0 10px}
.livep{position:sticky;top:16px}.livep-h{display:flex;gap:8px;align-items:baseline;justify-content:space-between;margin-bottom:12px}
.ph{position:relative;border:7px solid var(--k);border-radius:32px;overflow:hidden;background:#fff;aspect-ratio:9/17;width:100%;max-width:320px;margin:0 auto}
.ph iframe{position:absolute;top:0;left:0;width:390px;height:737px;border:0;transform-origin:0 0;background:#fff}
.livep-note{text-align:center;margin:12px 0 0}
.seg{display:none}.mob-only{display:none}
@media(max-width:900px){.mob-only{display:inline-flex}.seg{display:flex;background:#ECEADF;border-radius:999px;padding:4px;margin:0 0 16px;position:sticky;top:8px;z-index:6}
.seg button{flex:1;border:0;background:transparent;font:inherit;font-weight:700;padding:9px;border-radius:999px;cursor:pointer;color:var(--ink)}.seg button.on{background:var(--k);color:var(--y)}
body:not(.show-prev) .prevcol{display:none}body.show-prev .edcol{display:none}.livep{position:static}.ph{max-width:300px}}
.refqr{margin-top:16px;text-align:center;border:1px solid var(--line,#e5e5e5);border-radius:14px;padding:18px;background:#fff;color:#141414}.refqr svg{width:100%;max-width:260px;height:auto}.refqr p{margin:8px 0 0}
.opens{margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}.opens .lbl{font-weight:700;font-size:14px;display:block;margin-bottom:6px}.opens select{flex:1 1 240px;width:auto;min-width:0}
@media(max-width:600px){.period{padding:12px}.period.has-preset .period-top{display:none}.period .chips{gap:6px}.period .chip{padding:7px 11px;font-size:13.5px}}
@media(max-width:900px){
  .shell{grid-template-columns:1fr;grid-template-rows:auto 1fr}
  .side{position:sticky;top:0;z-index:30;height:auto;display:grid;grid-template-columns:1fr auto;align-items:center;padding:10px 0 0;gap:0;box-shadow:0 2px 10px rgba(0,0,0,.18)}
  .side .logo{padding:2px 16px 8px}.side .logo img{height:26px}
  .side .role,.side .grow{display:none}
  .side-foot{grid-row:1;grid-column:2;flex-direction:row;align-items:center;gap:2px;padding:0 10px 8px}.side form button{padding:6px 10px;font-size:13.5px}
  .cog summary{padding:0;width:40px;height:40px;justify-content:center;border-radius:999px}.cog summary span{display:none}
  .cog-menu{top:calc(100% + 8px);bottom:auto;left:auto;right:0;min-width:180px}
  .cog-menu a.nav{background:none;border-radius:10px}
  .side .navs{grid-column:1/-1;flex-direction:row;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;padding:0 12px 10px;gap:6px;scroll-padding:0 40px}
  .side .navs::-webkit-scrollbar{display:none}
  .side a.nav{flex:0 0 auto;white-space:nowrap;padding:8px 14px;font-size:14px;border-radius:999px;background:#232323}
  .side a.nav.on{background:var(--y)}
  .g3,.g4{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gmain{grid-template-columns:1fr}
  .bulkbar{top:var(--hdr,96px)}
}
@media(max-width:600px){
  body{font-size:15px}
  .main{padding:18px 14px 48px}
  .g2,.g3,.fgrid{grid-template-columns:1fr}
  .g4,.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
  .grid{gap:10px}
  .card{padding:16px;border-radius:14px;margin-bottom:12px}
  .stat{padding:13px 14px;border-radius:14px}.stat .l{font-size:12px;line-height:1.3}.stat .v{font-size:24px}.stat .d{font-size:12px;line-height:1.3}
  .top{margin-bottom:16px;gap:10px}.top>div:first-child{flex:1 1 100%}
  .top .row{width:100%}.top .row .btn,.top>.btn{flex:1 1 auto}
  .btn{min-height:44px}
  .chips,.tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -14px 14px;padding:0 14px}
  .period .chips{flex-wrap:wrap;overflow:visible;margin:0;padding:0}
  .statgrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px}.statgrid>.stat:last-child:nth-child(odd){grid-column:1/-1}
  .only-sm{display:block}.only-lg{display:none!important}
  .tagstats{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .savebar{position:sticky;bottom:0;z-index:5;background:var(--card);margin:8px -16px -16px;padding:12px 16px;border-top:1px solid var(--line);border-radius:0 0 14px 14px}
  .savebar .btn{flex:1 1 auto}
  .chips::-webkit-scrollbar,.tabs::-webkit-scrollbar{display:none}
  .chip,.tabs a{flex:0 0 auto;white-space:nowrap}
  input,select,textarea{font-size:16px}
  .filters input,.filters select{max-width:none!important;flex:1 1 100%}
  .bulkbar select,.bulkbar input{flex:1 1 100%;min-width:0}
  .copy{flex-wrap:wrap}
  /* tables become stacked cards */
  table:has(thead) thead{display:none}
  table:has(thead) tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 14px;padding:12px 0;border-bottom:1px solid var(--line);position:relative}
  table:has(thead) tr:last-child{border-bottom:0}
  table:has(thead) td{border:0;padding:0;text-align:left!important}
  table:has(thead) td:first-child{grid-column:1/-1;font-size:15.5px}
  table:has(thead) td[data-label]:not(:first-child)::before{content:attr(data-label);display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-bottom:1px}
  .sm-hide{display:none!important}
  table:has(thead) td.mv{grid-column:1/-1}table:has(thead) td.mv:empty{display:none}
  .move-form select{flex:1 1 auto;min-width:0;min-height:40px;font-size:16px}
  table:has(thead) td:last-child:has(.btn){position:absolute;right:0;top:10px}
  table:has(thead) tr:has(td:last-child .btn)>td:first-child,table:has(thead) tr:has(td:last-child .btn)>td:has(>input[type=checkbox])+td{padding-right:96px}
  table:has(thead) tr:has(>td>input[type=checkbox]){padding-left:36px}
  table:has(thead) td:has(>input[type=checkbox]){position:absolute;left:2px;top:13px;grid-column:auto!important}
  table:has(thead) td:has(>input[type=checkbox])+td{grid-column:1/-1;font-size:15.5px}
  table:has(thead) td:has(>input[type=checkbox])+td::before{display:none!important}
  table input[type=checkbox]{width:20px;height:20px}
  td,th{word-break:break-word}
  .themes{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  .identify{padding:26px 14px}
  .guide-hero{flex-direction:column;align-items:stretch}.guide-hero .btn{width:100%}
}
`;

function flash(q) {
  if (!q) return '';
  if (q.ok) return html`<div class="flash ok" role="status">${q.ok}</div>`;
  if (q.err) return html`<div class="flash err" role="alert">${q.err}</div>`;
  return '';
}

function doc(title, body, { bodyClass = '' } = {}) {
  return String(html`<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no, email=no, address=no, date=no"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · ${cfg.BRAND}</title>
<link rel="icon" href="/static/icon-32.png">
<link rel="preload" href="/static/archivo-wdth.woff2" as="font" type="font/woff2" crossorigin>
<style>${raw(CSS)}</style></head>
<body class="${bodyClass}">${body}
<script>(()=>{let tip=null,cur=null;const hide=()=>{if(tip){tip.remove();tip=null}if(cur){cur.classList.remove('on');cur=null}};const show=(el,x,y)=>{if(cur!==el){hide();cur=el;el.classList.add('on');tip=document.createElement('div');tip.className='ctip';el.dataset.tip.split('\\n').forEach((l,i)=>{const e=document.createElement(i<2?'b':'span');e.textContent=l;if(i===1){e.style.color='#fff';e.style.fontWeight='600'}tip.appendChild(e)});document.body.appendChild(tip)}const r=tip.getBoundingClientRect();let L=x+14,T=y+14;if(L+r.width>innerWidth-8)L=x-r.width-14;if(L<8)L=8;if(T+r.height>innerHeight-8)T=y-r.height-14;tip.style.left=L+'px';tip.style.top=T+'px'};document.addEventListener('mousemove',e=>{const h=e.target.closest&&e.target.closest('rect.hit');if(h)show(h,e.clientX,e.clientY);else if(cur&&!cur.dataset.pinned)hide()});document.addEventListener('click',e=>{const h=e.target.closest&&e.target.closest('rect.hit');if(h){const b=h.getBoundingClientRect();show(h,b.left+b.width/2,b.top+40);h.dataset.pinned='1'}else hide()});document.addEventListener('focusin',e=>{if(e.target.matches&&e.target.matches('rect.hit')){const b=e.target.getBoundingClientRect();show(e.target,b.left+b.width/2,b.top+40)}});addEventListener('scroll',()=>{if(cur)hide()},{passive:true})})();document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',()=>{const i=document.getElementById(b.dataset.copy);i.select();navigator.clipboard&&navigator.clipboard.writeText(i.value);b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)}));document.querySelectorAll('form[data-busy]').forEach(f=>f.addEventListener('submit',()=>{const b=f.querySelector('button');if(b){setTimeout(()=>{b.disabled=true;b.textContent=f.dataset.busy},0)}}));document.querySelectorAll('form[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}));document.querySelectorAll('.period .chips').forEach(c=>{const on=c.querySelector('.chip.on');if(on&&c.scrollWidth>c.clientWidth)c.scrollLeft=on.offsetLeft-c.clientWidth/2+on.offsetWidth/2});(()=>{const fr=document.querySelector('[data-live]'),f=document.querySelector('form[data-preview]');const fit=()=>document.querySelectorAll('.livep .ph').forEach(ph=>{const i=ph.querySelector('iframe'),s=ph.clientWidth/390;if(!s)return;i.style.transform='scale('+s+')';i.style.height=(ph.clientHeight/s)+'px'});addEventListener('resize',fit);fit();document.querySelectorAll('[data-seg]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.seg [data-seg]').forEach(x=>x.classList.toggle('on',x.dataset.seg===b.dataset.seg));document.body.classList.toggle('show-prev',b.dataset.seg==='preview');fit();scrollTo(0,0)}));if(!fr||!f)return;let t,n=0;const run=()=>{const my=++n;fetch(f.dataset.preview,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(f)),credentials:'same-origin'}).then(r=>r.ok?r.text():null).then(h=>{if(!h||my!==n)return;let y=0;try{y=fr.contentWindow.scrollY}catch(e){}fr.onload=()=>{try{fr.contentWindow.scrollTo(0,y)}catch(e){}};fr.srcdoc=h}).catch(()=>{})};const q=()=>{clearTimeout(t);t=setTimeout(run,250)};f.addEventListener('input',q);f.addEventListener('change',q);f.addEventListener('click',e=>{if(e.target.closest('[data-rep-add],[data-rep-remove]'))q()});run()})();document.querySelectorAll('.rep').forEach(box=>{const max=+box.dataset.max||99,adds=[...box.querySelectorAll('[data-rep-add]')],full=box.querySelector('.rep-full');let next=box.querySelectorAll('.rep-item').length;const items=()=>[...box.querySelectorAll(':scope>.rep-item')];const upd=()=>{const its=items(),n=its.length;adds.forEach(a=>a.hidden=n>=max);full.hidden=n<max;its.forEach((it,k)=>{it.querySelectorAll('[name],[id],label[for]').forEach(el=>{for(const a of ['name','id','for']){const v=el.getAttribute(a);if(v)el.setAttribute(a,v.replace(/^(f-\\w+?-|\\w+\\[)\\d+(\\]|-)/,'$1'+k+'$2'))}});const u=it.querySelector('[data-rep-up]'),d=it.querySelector('[data-rep-down]');if(u)u.disabled=k===0;if(d)d.disabled=k===n-1});if(n>next)next=n};adds.forEach(add=>add.addEventListener('click',()=>{if(items().length>=max)return;const tpl=box.querySelector(add.dataset.repAdd?'template[data-t="'+add.dataset.repAdd+'"]':'template');const w=document.createElement('div');w.innerHTML=tpl.innerHTML.replace(/__i__/g,String(next++));const el=w.firstElementChild;box.insertBefore(el,box._after?box._after.nextElementSibling:box.querySelector('template'));box._after=null;const f=el.querySelector('input:not([type=hidden]),textarea');if(f)f.focus();upd()}));box.addEventListener('click',e=>{const b=e.target.closest('[data-rep-remove]');if(!b)return;const it=b.closest('.rep-item');if(items().length<=1&&!box.classList.contains('xbs')){it.querySelectorAll('input:not([type=hidden]),textarea').forEach(i=>i.value='');const sm=it.querySelector('.rep-t')||it.querySelector('summary');if(sm)sm.textContent='New section';return}const f=it.closest('form');it.remove();upd();if(f)f.dispatchEvent(new Event('change'))});box.addEventListener('click',e=>{const b=e.target.closest('[data-rep-up],[data-rep-down]');if(!b)return;e.preventDefault();const it=b.closest('.rep-item'),up=b.hasAttribute('data-rep-up'),sib=up?it.previousElementSibling:it.nextElementSibling;if(!sib||!sib.classList.contains('rep-item'))return;if(up)box.insertBefore(it,sib);else box.insertBefore(sib,it);upd();b.focus();it.closest('form').dispatchEvent(new Event('change'))});box.addEventListener('input',e=>{const it=e.target.closest('details.rep-item');if(it&&/\\[title\\]$/.test(e.target.name)){(it.querySelector('.rep-t')||it.querySelector('summary')).textContent=e.target.value||'New section'}});upd()});
document.querySelectorAll('[data-mb]').forEach(mb=>{const tpl=k=>mb.querySelector('template[data-'+k+']').content.firstElementChild.cloneNode(true),secs=()=>[...mb.querySelectorAll('.mb-secs>.mb-sec')],form=mb.closest('form'),ping=()=>{if(form)form.dispatchEvent(new Event('change'))},all=mb.querySelector('[data-mb-all]');
const count=s=>{const n=[...s.querySelectorAll('.mb-n')].filter(i=>i.value.trim()).length;s.querySelector('.mb-ct').textContent=n===1?'1 dish':n+' dishes'};
const allLabel=()=>{const ss=secs();mb.querySelector('.mb-top').hidden=ss.length<2;all.textContent=ss.every(s=>s.classList.contains('shut'))?'Open all sections':'Fold all sections'};
const setShut=(s,shut)=>{s.classList.toggle('shut',shut);s.querySelector('[data-mb-toggle].mb-tg').setAttribute('aria-expanded',shut?'false':'true')};
const renum=()=>{const ss=secs();ss.forEach((s,si)=>{s.querySelector('.mb-h').name='menu['+si+'][h]';[...s.querySelectorAll('.mb-it')].forEach((it,ki)=>it.querySelectorAll('[data-f]').forEach(i=>{i.name='menu['+si+'][items]['+ki+']['+i.dataset.f+']'}));s.querySelector('[data-mb-up]').disabled=si===0;s.querySelector('[data-mb-down]').disabled=si===ss.length-1;count(s)});allLabel()};
const addItem=(sec,after)=>{setShut(sec,false);const it=tpl('it'),list=sec.querySelector('.mb-items');list.insertBefore(it,after?after.nextElementSibling:null);renum();it.querySelector('.mb-n').focus();return it};
mb.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!mb.contains(b))return;const sec=b.closest('.mb-sec'),it=b.closest('.mb-it');
if(b.hasAttribute('data-mb-all')){const shut=!secs().every(s=>s.classList.contains('shut'));secs().forEach(s=>setShut(s,shut));allLabel();return}
if(b.hasAttribute('data-mb-toggle')){setShut(sec,!sec.classList.contains('shut'));allLabel();return}
if(b.hasAttribute('data-mb-additem'))addItem(sec);
else if(b.hasAttribute('data-mb-addsub')){setShut(sec,false);const x=tpl('sub');sec.querySelector('.mb-items').appendChild(x);renum();x.querySelector('.mb-s').focus()}
else if(b.hasAttribute('data-mb-addsec')){const s=tpl('sec');mb.querySelector('.mb-secs').appendChild(s);renum();s.querySelector('.mb-h').focus()}
else if(b.hasAttribute('data-mb-del')){if(it.classList.contains('mb-sub')||sec.querySelectorAll('.mb-it').length>1){const nx=it.nextElementSibling||it.previousElementSibling;it.remove();if(nx)nx.querySelector('input').focus();else addItem(sec)}else{it.querySelectorAll('input').forEach(i=>i.value='');it.querySelector('.mb-more').hidden=true;const d=it.querySelector('[data-mb-details]');d.classList.remove('on');d.setAttribute('aria-expanded','false')}renum()}
else if(b.hasAttribute('data-mb-delsec')){const n=[...sec.querySelectorAll('.mb-n')].filter(i=>i.value.trim()).length;if(n&&!confirm('Remove this section and the '+n+' dish'+(n>1?'es':'')+' in it?'))return;if(secs().length>1)sec.remove();else{sec.querySelectorAll('input').forEach(i=>i.value='');sec.querySelectorAll('.mb-it').forEach((x,k)=>{if(k)x.remove()})}renum()}
else if(b.hasAttribute('data-mb-up')||b.hasAttribute('data-mb-down')){const up=b.hasAttribute('data-mb-up'),sib=up?sec.previousElementSibling:sec.nextElementSibling;if(!sib)return;sec.parentNode.insertBefore(up?sec:sib,up?sib:sec);renum();if(!b.disabled)b.focus()}
else if(b.hasAttribute('data-mb-details')){const m=it.querySelector('.mb-more'),open=m.hidden;m.hidden=!open;b.setAttribute('aria-expanded',open?'true':'false');b.classList.toggle('on',open||[...m.querySelectorAll('input')].some(i=>i.value.trim()));if(open)m.querySelector('input').focus()}
else return;ping()});
mb.addEventListener('input',e=>{if(e.target.classList.contains('mb-n'))count(e.target.closest('.mb-sec'))});
mb.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.target.tagName!=='INPUT')return;e.preventDefault();const sec=e.target.closest('.mb-sec'),it=e.target.closest('.mb-it');if(!it){setShut(sec,false);allLabel();const f=sec.querySelector('.mb-n');if(f)f.focus();else addItem(sec);return}const nx=it.nextElementSibling,nn=nx&&nx.querySelector('.mb-n');if(nn&&!nn.value.trim()){nn.focus();return}addItem(sec,it);ping()});
const moveIt=(it,dir)=>{const sec=it.closest('.mb-sec'),sib=dir<0?it.previousElementSibling:it.nextElementSibling;if(sib)it.parentNode.insertBefore(it,dir<0?sib:sib.nextElementSibling);else{const ss=secs(),o=ss[ss.indexOf(sec)+dir];if(!o)return;setShut(o,false);const l=o.querySelector('.mb-items');l.insertBefore(it,dir<0?null:l.firstElementChild);allLabel()}renum();it.querySelector('.mb-g').focus();it.scrollIntoView({block:'nearest'});ping()};
mb.addEventListener('keydown',e=>{const g=e.target.closest&&e.target.closest('[data-mb-grip]');const inField=e.altKey&&e.target.tagName==='INPUT'&&e.target.closest('.mb-it');if((!g&&!inField)||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;e.preventDefault();moveIt(e.target.closest('.mb-it'),e.key==='ArrowUp'?-1:1)});
let drag=null;
mb.addEventListener('pointerdown',e=>{const g=e.target.closest('[data-mb-grip]');if(!g||e.button>0)return;e.preventDefault();const it=g.closest('.mb-it');drag={it,id:e.pointerId,y:e.clientY};try{g.setPointerCapture(e.pointerId)}catch(_){}it.classList.add('drag');mb.classList.add('dragging')});
mb.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();drag.y=e.clientY;const it=drag.it;it.style.visibility='hidden';const el=document.elementFromPoint(e.clientX,e.clientY);it.style.visibility='';const over=el&&el.closest('.mb-it'),list=el&&el.closest('.mb-items'),head=el&&el.closest('.mb-sh');
if(over&&over!==it&&mb.contains(over)){const r=over.getBoundingClientRect();over.parentNode.insertBefore(it,e.clientY<r.top+r.height/2?over:over.nextElementSibling)}
else if(list&&!over&&mb.contains(list)&&!list.contains(it))list.appendChild(it);
else if(head&&mb.contains(head)){const sec=head.closest('.mb-sec');if(!sec.contains(it)){setShut(sec,false);sec.querySelector('.mb-items').appendChild(it)}}
const m=60;if(e.clientY<m)scrollBy(0,-12);else if(e.clientY>innerHeight-m)scrollBy(0,12)});
const drop=e=>{if(!drag||e.pointerId!==drag.id)return;drag.it.classList.remove('drag');mb.classList.remove('dragging');drag=null;renum();allLabel();ping()};
mb.addEventListener('pointerup',drop);mb.addEventListener('pointercancel',drop);
renum()});
function wtPalette(img){try{const n=48,c=document.createElement('canvas');c.width=c.height=n;const x=c.getContext('2d');x.drawImage(img,0,0,n,n);const d=x.getImageData(0,0,n,n).data,m=new Map();let light=0,tot=0;
for(let i=0;i<d.length;i+=4){if(d[i+3]<128)continue;const r=d[i],g=d[i+1],b=d[i+2];tot++;if(.299*r+.587*g+.114*b>235){light++;continue}const k=(r>>4)<<8|(g>>4)<<4|(b>>4),e=m.get(k)||{r:0,g:0,b:0,n:0};e.r+=r;e.g+=g;e.b+=b;e.n++;m.set(k,e)}
const cols=[...m.values()].map(e=>{const r=e.r/e.n,g=e.g/e.n,b=e.b/e.n,mx=Math.max(r,g,b),mn=Math.min(r,g,b),s=mx?(mx-mn)/mx:0;return{r,g,b,s,n:e.n,score:e.n*(.3+s)}}).filter(c=>c.n>=Math.max(2,tot*.03)).sort((a,b)=>b.score-a.score);
const out=[];for(const c of cols){if(out.every(o=>Math.hypot(o.r-c.r,o.g-c.g,o.b-c.b)>70))out.push(c);if(out.length>=4)break}
const hx=c=>'#'+[c.r,c.g,c.b].map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
const a=out.find(c=>c.s>.25)||out[0];const lum=a?.299*a.r+.587*a.g+.114*a.b:0;
const lightLogo=tot>0&&light/tot>.5;
let theme='classic';if(lightLogo)theme='midnight';else if(a&&a.s>.5&&lum>90)theme='bold';else if(a&&lum<90)theme='clean';
const top=[];for(const c of [...cols].sort((p,q)=>q.n-p.n)){if(top.every(o=>Math.hypot(o.r-c.r,o.g-c.g,o.b-c.b)>70))top.push(c);if(top.length>=2)break}
if(!a&&lightLogo)return{colors:['#FFFFFF'],accent:'#FFFFFF',theme:'midnight',light:true,top:[]};
return{colors:out.map(hx),accent:a?hx(a):null,theme,light:lightLogo,top:top.map(hx)}}catch(e){return null}}
// "Main colour": the logo's two most-used colours; tapping one makes it the page's accent colour.
function wtAccFill(f,src){const box=f&&f.querySelector('[data-acc-pick]');if(!box)return;if(!src){box.hidden=true;return}const im=new Image();im.onload=()=>{const p=wtPalette(im),ac=f.querySelector('input[name=accent]');if(!p||!p.top||!p.top.length||!ac){box.hidden=true;return}const opts=box.querySelector('.acc-opts');opts.innerHTML=p.top.map((c,i)=>'<button type="button" class="acc-opt" data-c="'+c+'" aria-pressed="false"><span class="sw-dot" style="background:'+c+'"></span><span>'+(i?'Second colour':'Most used')+'<br><span class="hint">'+c+'</span></span></button>').join('');const mark=()=>opts.querySelectorAll('.acc-opt').forEach(b=>b.setAttribute('aria-pressed',b.dataset.c.toLowerCase()===ac.value.toLowerCase()?'true':'false'));mark();if(!box.dataset.wired){box.dataset.wired='1';ac.addEventListener('input',()=>box._mark&&box._mark());ac.addEventListener('change',()=>box._mark&&box._mark());opts.addEventListener('click',e=>{const b=e.target.closest('.acc-opt');if(!b)return;ac.value=b.dataset.c.toLowerCase();ac.dispatchEvent(new Event('input',{bubbles:true}));ac.dispatchEvent(new Event('change',{bubbles:true}))})}box._mark=mark;box.hidden=false};im.onerror=()=>{box.hidden=true};im.src=src}
// Unsaved changes are kept in this browser, so closing the tab halfway loses nothing. Offered back next time; cleared on Save.
document.querySelectorAll('form[data-draft]').forEach(f=>{const key=f.dataset.draft,pre=key.replace(/-\\d+$/,'-'),skip=/^(_csrf|wizard|sec|tags_present)$/;let ls;try{ls=window.localStorage;ls.length}catch(_){return}
try{Object.keys(ls).forEach(k=>{if(k.startsWith(pre)&&k!==key)ls.removeItem(k)})}catch(_){}
const ser=()=>{const out=[];new FormData(f).forEach((v,k)=>{if(typeof v==='string'&&!skip.test(k))out.push([k,v])});return out};const base=JSON.stringify(ser());let tm=0;
const keep=()=>{clearTimeout(tm);tm=setTimeout(()=>{const now=ser();try{if(JSON.stringify(now)===base)ls.removeItem(key);else ls.setItem(key,JSON.stringify({t:Date.now(),f:now}))}catch(_){}},700)};
f.addEventListener('input',keep);f.addEventListener('change',keep);f.addEventListener('submit',()=>{clearTimeout(tm);try{ls.removeItem(key)}catch(_){}});
if(f.hasAttribute('data-restored'))return;let d=null;try{d=JSON.parse(ls.getItem(key)||'null')}catch(_){}if(!d||!d.f||JSON.stringify(d.f)===base)return;
const bar=document.createElement('div');bar.className='flash warn draftbar';bar.setAttribute('role','status');const when=new Date(d.t);bar.innerHTML='<span>You have changes you didn\u2019t save ('+when.toLocaleString([], {weekday:'short',hour:'2-digit',minute:'2-digit'})+').</span> <button type="button" class="btn sm" data-draft-yes>Bring them back</button> <button type="button" class="btn sm ghost" data-draft-no>Discard</button>';
const card=f.closest('.card')||f;card.parentNode.insertBefore(bar,card);
bar.querySelector('[data-draft-no]').addEventListener('click',()=>{try{ls.removeItem(key)}catch(_){}bar.remove()});
bar.querySelector('[data-draft-yes]').addEventListener('click',()=>{const g=document.createElement('form');g.method='post';g.action=f.dataset.restore;const add=(k,v)=>{const i=document.createElement('input');i.type='hidden';i.name=k;i.value=v;g.appendChild(i)};const c=f.querySelector('input[name=_csrf]');if(c)add('_csrf',c.value);d.f.forEach(([k,v])=>add(k,v));document.body.appendChild(g);g.submit()})});
document.querySelectorAll('[data-btype-form]').forEach(f=>{const sync=()=>{const c=f.querySelector('input[name=business_type]:checked'),pg=c?c.dataset.page:'';f.querySelectorAll('.ptype').forEach(b=>{const on=!!pg&&b.value===pg;b.classList.toggle('rec',on);const t=b.querySelector('.best');if(t)t.hidden=!on})};f.addEventListener('change',e=>{if(e.target.name==='business_type'){sync();try{localStorage.setItem('wt-btype',e.target.value)}catch(_){}}});try{const v=localStorage.getItem('wt-btype');const r=v!=null&&f.querySelector('input[name=business_type][value="'+v+'"]');if(r)r.checked=true}catch(_){}sync()});
document.querySelectorAll('.gfind').forEach(box=>{const f=box.closest('form'),q=box.querySelector('[data-gfind-q]'),res=box.querySelector('[data-gfind-res]'),biz=f&&f.querySelector('input[name=business],input[name=property],input[name=title]');const fill=()=>{if(!q.value&&biz&&biz.value)q.value=biz.value};if(biz&&biz.value&&!q.value)q.placeholder=biz.value+', town';const esc=t=>String(t||'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const go=()=>{fill();const t=q.value.trim();if(t.length<3){q.focus();return}if(!res){window.open('https://www.google.com/search?q='+encodeURIComponent(t),'_blank','noopener');return}res.innerHTML='<p class="gfind-msg hint">Searching…</p>';fetch(box.dataset.gfind+'?q='+encodeURIComponent(t),{credentials:'same-origin'}).then(r=>r.json()).then(j=>{if(!j.ok){res.innerHTML='<p class="gfind-msg">'+esc(j.error)+'</p>';return}if(!j.places.length){res.innerHTML='<p class="gfind-msg">Nothing found. Try adding your town, or paste the link instead.</p>';return}res.innerHTML='<p class="gfind-msg hint">Tap your business:</p>'+j.places.map((p,i)=>'<button type="button" class="gfind-hit" data-i="'+i+'"><b>'+esc(p.name)+'</b><span class="hint">'+esc(p.address)+'</span></button>').join('');res.onclick=e=>{const b=e.target.closest('.gfind-hit');if(!b)return;const p=j.places[b.dataset.i];if(box.hasAttribute('data-gfind-connect')){const l=f&&f.querySelector('input[name=link]');if(!l||!p.id)return;l.value=p.id;res.innerHTML='<p class="gfind-msg hint">Connecting '+esc(p.name)+'…</p>';f.submit();return}const g=f.querySelector('input[name=google_url]');if(g){g.value=p.reviewUrl;g.dispatchEvent(new Event('input',{bubbles:true}));g.dispatchEvent(new Event('change',{bubbles:true}))}res.innerHTML='<p class="gfind-msg"><b>Done.</b> Your review link for '+esc(p.name)+' is filled in.</p>';if(p.id)fetch(box.dataset.gfind+'/info?id='+encodeURIComponent(p.id),{credentials:'same-origin'}).then(r=>r.json()).then(v=>{if(!v.ok||v.count==null)return;const m=document.createElement('p');m.className='gfind-msg gfind-count';m.innerHTML=(v.rating?'<span class="gstars" style="--p:'+Math.round(v.rating/5*100)+'%" role="img" aria-label="'+v.rating.toFixed(1)+' out of 5 stars">★★★★★</span> <b>'+v.rating.toFixed(1)+'</b> · ':'')+'<b>'+v.count.toLocaleString('en-GB')+' Google review'+(v.count===1?'':'s')+'</b> right now. Once you save, your dashboard shows your live Google rating and review count.';res.appendChild(m)}).catch(()=>{})}}).catch(()=>{res.innerHTML='<p class="gfind-msg">Could not search just now. Paste the link instead.</p>'})};
const b=box.querySelector('[data-gfind-go],[data-gfind-web-go]');b.addEventListener('click',go);q.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();go()}})});
document.querySelectorAll('[data-acc-pick][data-logo]').forEach(box=>{if(box.dataset.logo)wtAccFill(box.closest('form'),box.dataset.logo)});
document.querySelectorAll('table').forEach(t=>{const hs=[...t.querySelectorAll('thead th')].map(th=>th.textContent.trim());if(!hs.length)return;const hide=[...t.querySelectorAll('thead th')].map(th=>th.classList.contains('sm-hide'));t.querySelectorAll('tbody tr').forEach(tr=>[...tr.children].forEach((td,i)=>{if(hs[i])td.dataset.label=hs[i];if(hide[i])td.classList.add('sm-hide')}))});
document.addEventListener('click',e=>document.querySelectorAll('details.cog[open]').forEach(d=>{if(!d.contains(e.target))d.open=false}));document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('details.cog[open]').forEach(d=>{d.open=false;d.querySelector('summary').focus()})});
(()=>{const on=document.querySelector('.side .navs a.on');if(on&&on.parentElement.scrollWidth>on.parentElement.clientWidth)on.parentElement.scrollLeft=on.offsetLeft-16;const sd=document.querySelector('.side');if(sd)document.documentElement.style.setProperty('--hdr',sd.offsetHeight+'px');})();
document.querySelectorAll('[data-identify]').forEach(box=>{let since=Date.now()-1500;const list=box.querySelector('.identify-list'),wait=box.querySelector('.identify-wait');const seen=new Map();const dev={ios:'iPhone',android:'Android',other:'phone'};const esc=s=>String(s||'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const draw=now=>{list.innerHTML=[...seen.values()].sort((a,b)=>b.at-a.at).map((t,i)=>'<a class="identify-hit'+(i===0&&now-t.at<8000?' new':'')+'" href="'+esc(t.href)+'"><span><span class="code mono">'+esc(t.code)+'</span><br><span class="hint">'+esc([t.label||'No label',t.type,t.owner].filter(Boolean).join(' · '))+'</span></span><span class="hint">'+esc(dev[t.device]||'phone')+', '+Math.max(1,Math.round((now-t.at)/1000))+'s ago →</span></a>').join('');if(seen.size){wait.innerHTML='<b>Tap another tag any time.</b>';const pl=box.querySelector('.pulse');if(pl)pl.style.display='none'}};
const poll=()=>fetch(box.dataset.identify+'?since='+since,{credentials:'same-origin'}).then(r=>r.ok?r.json():null).then(d=>{if(!d)return;d.tags.forEach(t=>seen.set(t.code,t));draw(d.now)}).catch(()=>{});
poll();setInterval(()=>{if(!document.hidden)poll()},2000);});
document.querySelectorAll('[data-selall]').forEach(all=>{const f=all.closest('form');const boxes=()=>[...f.querySelectorAll('input[name=ids]')];const cnt=f.querySelector('[data-selcount]');const upd=()=>{const n=boxes().filter(b=>b.checked).length;if(cnt)cnt.textContent=n?n+' selected':'None selected';all.checked=n>0&&n===boxes().length;all.indeterminate=n>0&&n<boxes().length;};all.addEventListener('change',()=>{boxes().forEach(b=>b.checked=all.checked);upd()});f.addEventListener('change',e=>{if(e.target.name==='ids')upd()});const act=f.querySelector('select[name=action]');if(act){const sh=()=>f.querySelectorAll('[data-for]').forEach(el=>{el.hidden=el.dataset.for!==act.value});act.addEventListener('change',sh);sh();}f.addEventListener('submit',e=>{if(!boxes().some(b=>b.checked)){e.preventDefault();alert('Tick at least one tag first.');return}if(act&&act.value==='delete'&&!confirm('Delete the selected unused tags? This cannot be undone.'))e.preventDefault();});upd();});
document.querySelectorAll('[data-filter]').forEach(inp=>{const box=inp.closest('.picker');inp.addEventListener('input',()=>{const q=inp.value.trim().toLowerCase();let n=0;box.querySelectorAll('[data-filter-item]').forEach(el=>{const show=!q||el.dataset.filterItem.includes(q);el.hidden=!show;if(show)n++});const none=box.querySelector('.pick-none');if(none)none.hidden=n>0;});inp.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault()});});
var WT_THEME_NAMES={classic:'Classic',midnight:'Midnight',clean:'Clean',warm:'Warm',bold:'Bold'};
function wtDots(cols){return cols.map(c=>'<span class="sw-dot" style="background:'+c+'"></span>').join('')}
document.querySelectorAll('.suggest[data-logo]').forEach(box=>{const img=new Image();img.onload=()=>{const p=wtPalette(img);if(!p||!p.accent)return;
box.querySelector('.sws').innerHTML=wtDots(p.colors);box.querySelector('.rec').textContent='Recommended theme: '+WT_THEME_NAMES[p.theme];box.hidden=false;
box.querySelector('[data-apply-suggest]').addEventListener('click',()=>{const f=box.closest('form');const ac=f.querySelector('input[name=accent]');if(ac)ac.value=p.accent.toLowerCase();const t=f.querySelector('input[name=theme][value='+p.theme+']');if(t)t.checked=true;box.querySelector('[data-apply-suggest]').textContent='Applied. Now save';});};img.src=box.dataset.logo;});
document.querySelectorAll('form[data-logo-first] input[type=file][name=logo]').forEach(inp=>inp.addEventListener('change',()=>{const f=inp.closest('form'),file=inp.files[0],box=f.querySelector('[data-live-suggest]');if(!file){box.hidden=true;return}const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const p=wtPalette(img);if(!p||!p.accent)return;f.querySelector('[name=logo_accent]').value=p.accent;f.querySelector('[name=logo_theme]').value=p.theme;const ll=f.querySelector('[name=logo_light]');if(ll)ll.value=p.light?'1':'';const ac=f.querySelector('input[name=accent]');if(ac)ac.value=p.accent.toLowerCase();const t=f.querySelector('input[name=theme][value='+p.theme+']');if(t)t.checked=true;box.querySelector('.sws').innerHTML=wtDots(p.colors);box.querySelector('.rec').textContent='We picked the '+WT_THEME_NAMES[p.theme]+' theme and your accent colour. Change them below if you like.';box.hidden=false;};img.src=r.result};r.readAsDataURL(file);}));
document.querySelectorAll('form:not([data-logo-first]) input[type=file][name=logo]').forEach(inp=>inp.addEventListener('change',()=>{const f=inp.closest('form'),file=inp.files[0];if(!file)return;const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const p=wtPalette(img);if(!p||!p.accent)return;f.querySelector('[name=logo_accent]').value=p.accent;f.querySelector('[name=logo_theme]').value=p.theme;f.querySelector('[name=logo_light]').value=p.light?'1':'';const pv=f.querySelector('.logo-preview');if(pv)pv.innerHTML=' '+wtDots(p.colors)+' → '+WT_THEME_NAMES[p.theme];};img.src=r.result};r.readAsDataURL(file);}));
document.querySelectorAll('form[data-wizard]').forEach(f=>{const steps=[...f.querySelectorAll('.wz-step')],prog=f.querySelector('.wz-prog'),back=f.querySelector('[data-wz-back]'),next=f.querySelector('[data-wz-next]'),save=f.querySelector('[data-wz-save]'),edit=f.dataset.mode==='edit',base=f.getAttribute('action').split('#')[0];if(!steps.length)return;let sec=f.querySelector('input[name=sec]');if(!sec){sec=document.createElement('input');sec.type='hidden';sec.name='sec';f.appendChild(sec)}const nm=f.querySelector('.wz-name');if(edit&&nm){const h=steps[0].querySelector('.wz-hint');if(h)h.after(nm);else steps[0].prepend(nm)}let i=Math.min(steps.length-1,Math.max(0,(parseInt((location.hash.match(/^#s(\\d+)$/)||[])[1],10)||1)-1)),seen=i;const tabs=steps.map((s,k)=>{const li=document.createElement('li'),b=document.createElement('button');b.type='button';b.textContent=s.dataset.title;b.dataset.k=(k+1)+'. ';b.addEventListener('click',()=>go(k));li.appendChild(b);prog.appendChild(li);return li});const show=(scroll)=>{document.querySelectorAll('[data-wz-first]').forEach(x=>{x.hidden=i!==0});steps.forEach((s,k)=>{s.hidden=k!==i;if(k===i)s.querySelectorAll('details.box').forEach(d=>{if(!d.classList.contains('rep-item')&&!d.classList.contains('howto')&&d.querySelector('[data-logo-box]'))d.open=true})});seen=Math.max(seen,i);back.hidden=i===0;next.hidden=i===steps.length-1;save.hidden=!edit&&i!==steps.length-1;tabs.forEach((li,k)=>{li.className=k===i?'now':(!edit&&k<=seen?'done':'');const b=li.firstChild;if(k===i){b.setAttribute('aria-current','step');li.dataset.n=(edit?'':'Step ')+(k+1)+' of '+steps.length+': '}else b.removeAttribute('aria-current')});const bar=f.querySelector('.wz-bar i');if(bar)bar.style.width=((i+1)/steps.length*100)+'%';sec.value=i+1;if(history.replaceState)history.replaceState(null,'',location.pathname+location.search+'#s'+(i+1));const cur=tabs[i];if(cur&&cur.scrollIntoView&&prog.scrollWidth>prog.clientWidth)prog.scrollLeft=cur.offsetLeft-prog.clientWidth/2+cur.offsetWidth/2;if(scroll)scrollTo({top:0,behavior:'smooth'})};const go=k=>{if(k===i)return;i=k;show(true)};next.addEventListener('click',()=>{if(i<steps.length-1){i++;show(true)}});back.addEventListener('click',()=>{if(i>0){i--;show(true)}});f.addEventListener('invalid',e=>{const k=steps.findIndex(s=>s.contains(e.target));if(k>=0&&k!==i){i=k;show(false);setTimeout(()=>{try{e.target.focus()}catch(_){}},50)}},true);show(false)});
document.addEventListener('change',e=>{const s=e.target.closest&&e.target.closest('[data-ff-type]');if(!s)return;const o=s.closest('.ffq').querySelector('.ff-opts');if(o){o.hidden=s.value!=='choice';if(!o.hidden)o.querySelector('input').focus()}});document.querySelectorAll('[data-socs]').forEach(list=>{const box=list.parentNode,sel=box.querySelector('[data-soc-add]'),wrap=sel&&sel.parentNode;const sync=()=>{if(!sel)return;let left=0;[...sel.options].forEach(o=>{if(!o.value)return;const row=list.querySelector('[data-soc="'+o.value+'"]'),used=row&&!row.hidden;o.hidden=used;o.disabled=used;if(!used)left++});wrap.hidden=!left};list.querySelectorAll('.soc-f').forEach(f=>{const i=f.querySelector('.soc-main input'),x=f.querySelector('[data-soc-clear]');x.addEventListener('click',()=>{i.value='';f.hidden=true;i.dispatchEvent(new Event('input',{bubbles:true}));sync();if(sel)sel.focus()})});if(sel)sel.addEventListener('change',()=>{const k=sel.value;sel.value='';const row=k&&list.querySelector('[data-soc="'+k+'"]');if(!row)return;row.hidden=false;list.appendChild(row);const cb=row.querySelector('.soc-show input');if(cb)cb.checked=true;sync();row.querySelector('.soc-main input').focus()});sync()});document.querySelectorAll('[data-logo-box]').forEach(box=>{const f=box.closest('form'),inp=box.querySelector('[data-logo-file]'),st=box.querySelector('[data-logo-status]'),th=box.querySelector('.logo-thumb'),rm=box.querySelector('[data-logo-remove]'),pick=inp.closest('label'),csrf=((f&&f.querySelector('input[name=_csrf]'))||{}).value||'';const refresh=()=>{if(f)f.dispatchEvent(new Event('change'))};const show=src=>{th.innerHTML='';if(src){const im=new Image();im.src=src;im.alt='';th.appendChild(im)}else th.innerHTML='<span>+</span>';rm.hidden=!src;if(pick&&pick.firstChild)pick.firstChild.textContent=(src?'Change ':'Choose ')+(box.dataset.kind||'logo');const h=!box.dataset.kind&&f&&f.querySelector('[data-logo-hint]');if(h)h.textContent=src?'Logo added':'No logo yet'};
inp.addEventListener('change',()=>{const file=inp.files[0];inp.value='';if(!file)return;if(file.size>2097152){st.textContent='That image is over 2 MB. Try a smaller one.';return}st.textContent='Uploading…';const fd=new FormData();fd.append('logo',file);fetch(box.dataset.up,{method:'POST',body:fd,headers:{Accept:'application/json'},credentials:'same-origin'}).then(r=>r.json()).then(j=>{if(!j.ok){st.textContent=j.error||'Upload failed.';return}show(j.logo);st.textContent='Logo added.';if(!box.dataset.kind)wtAccFill(f,j.logo);const mt=box.querySelector('[data-logo-match]');if(!mt||!mt.checked){st.textContent=box.dataset.kind?'Photo added.':'Logo added.';return refresh()}const im=new Image();im.onload=()=>{const p=wtPalette(im);if(p&&p.accent&&f){const ac=f.querySelector('input[name=accent]');if(ac)ac.value=p.accent.toLowerCase();const t=f.querySelector('input[name=theme][value='+p.theme+']');if(t)t.checked=true;const ll=f.querySelector('input[type=hidden][name=logo_light]');if(ll)ll.value=p.light?'1':'';const pk=f.querySelector('[data-acc-pick]');if(pk&&pk._mark)pk._mark();st.textContent='Logo added and the page colours matched to it.';const cu=box.dataset.up.replace(/\\/logo(?=\\?|$)/,'/colours').replace(/\\?.*$/,'');fetch(cu,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:csrf,logo_accent:p.accent,logo_theme:p.theme,logo_light:p.light?'1':''}),credentials:'same-origin'}).then(r=>r.json()).then(j=>{if(!j.ok)st.textContent='Logo added. Press Save page to keep the new colours.'}).catch(()=>{st.textContent='Logo added. Press Save page to keep the new colours.'})}refresh()};im.onerror=refresh;im.src=j.logo}).catch(()=>{st.textContent='Upload failed. Check your connection and try again.'})});
rm.addEventListener('click',()=>{fetch(box.dataset.rm,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({_csrf:csrf}),credentials:'same-origin'}).then(r=>r.json()).then(j=>{if(j.ok){show('');if(!box.dataset.kind)wtAccFill(f,'');st.textContent=box.dataset.kind?'Photo removed.':'Logo removed.';refresh()}}).catch(()=>{st.textContent='Could not remove it. Try again.'})})});
</script>
</body></html>`);
}

// "Responses" shows once a page has a form switched on (or answers have come in), with a count of unread ones.
function respNav(u) {
  if (!u) return [];
  const { db } = require('./db');
  const n = db.prepare('SELECT COUNT(*) n, SUM(read_at IS NULL) unread FROM form_responses WHERE user_id=?').get(u.id);
  const on = n.n || db.prepare('SELECT data FROM pages WHERE user_id=?').all(u.id).some(p => { try { return require('./forms').isOn(JSON.parse(p.data || '{}')); } catch { return false; } });
  return on ? [['/app/responses', 'Responses', n.unread || 0]] : [];
}

const NAV = {
  customer: [['/app', 'Dashboard'], ['/app/tags', 'My tags'], ['/app/pages', 'Pages'], ['/app/reviews', 'Reviews']],
  settings: [['/app/account', 'Account'], ['/app/billing', 'Plan & billing'], ['/app/guides', 'Help']],
  admin: [['/admin', 'Overview'], ['/admin/customers', 'Customers'], ['/admin/pages', 'Pages'], ['/admin/tags', 'Tags'], ['/admin/enquiries', 'Enquiries'], ['/admin/sales', 'Sales team'], ['/admin/settings', 'Settings'], ['/admin/audit', 'Activity log'], ['/app', 'Preview customer portal']],
};

function page(req, title, body, { area = 'customer' } = {}) {
  const u = req.user;
  const items = u && u.role === 'admin' && area === 'admin' ? NAV.admin.filter(([h]) => h !== '/admin/sales' || cfg.SALES_TEAM) : NAV.customer.filter(([h]) => h !== '/app/reviews' || require('./reviews').reviewsOn()).concat(respNav(u), u && u.role === 'admin' ? [['/admin', 'Admin portal']] : []);
  const path = req.path === '/' ? req.baseUrl || '/' : req.baseUrl + req.path;
  const isOn = href => href === path || (href !== '/app' && href !== '/admin' && path.startsWith(href));
  const settingsOn = NAV.settings.some(([h]) => isOn(h));
  return doc(title, html`
<div class="shell">
  <nav class="side" aria-label="Main">
    <a class="logo" href="${area === 'admin' ? '/admin' : '/app'}"><img src="/static/wordmark-light.png" alt="${cfg.BRAND}"></a>
    <div class="role">${area === 'admin' ? 'Admin portal' : (u.business_name || u.name || 'My account')}</div>
    <div class="navs">${items.map(([h, l, c]) => html`<a class="nav ${isOn(h) ? 'on' : ''}" href="${h}" ${isOn(h) ? 'aria-current="page"' : ''}>${l}${c ? html`<span class="nbadge" aria-label="${c} new">${c > 99 ? '99+' : c}</span>` : ''}</a>`)}</div>
    <div class="grow"></div>
    <div class="side-foot">
      ${area === 'admin' ? '' : html`<details class="cog ${settingsOn ? 'on' : ''}"><summary aria-label="Settings and help"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Settings &amp; help</span></summary>
        <div class="cog-menu">${NAV.settings.map(([h, l]) => html`<a class="nav ${isOn(h) ? 'on' : ''}" href="${h}" ${isOn(h) ? 'aria-current="page"' : ''}>${l}</a>`)}</div></details>`}
      <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${req.session.csrf}"><button>Sign out</button></form>
    </div>
  </nav>
  <main class="main" id="main">${flash(req.query)}${body}</main>
</div>`);
}

function authPage(title, body) {
  return doc(title, html`<div class="auth"><div class="wrapper">${cfg.HOMEPAGE_URL ? html`<a class="home" href="${cfg.HOMEPAGE_URL}">← Back to homepage</a>` : ''}<div class="panel"><img src="/static/wordmark.png" alt="${cfg.BRAND}">${body}</div></div></div>`);
}

const csrfField = req => html`<input type="hidden" name="_csrf" value="${req.session ? req.session.csrf : ''}">`;

module.exports = { doc, page, authPage, csrfField, flash, CSS };
