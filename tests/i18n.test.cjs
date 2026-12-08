const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { setImmediate: wait } = require("node:timers/promises");
const { JSDOM, VirtualConsole } = require("jsdom");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

function page(file, locale, url = "", fetch) {
  const dom = new JSDOM(read("static/" + file), {
    url: "https://oneshot.test/" + url, runScripts: "outside-only", virtualConsole: new VirtualConsole(),
  });
  const { window } = dom;
  if (locale) window.localStorage.setItem("oneshot.language", locale);
  if (fetch) window.fetch = fetch;
  for (const script of window.document.querySelectorAll("script")) {
    const asset = script.getAttribute("src");
    if (asset?.startsWith("/static/shared/") || fetch && !script.defer && script.type !== "module") {
      vm.runInContext(asset ? read(new URL(script.src).pathname.slice(1)) : script.textContent, dom.getInternalVMContext());
    }
  }
  return dom;
}

function json(value) {
  return { ok: true, json: async () => value, text: async () => JSON.stringify(value) };
}

async function run() {
  const chinese = page("index.html");
  const english = page("index.html", "en");
  const zh = chinese.window.document;
  const en = english.window.document;
  assert.equal(zh.documentElement.lang, "zh-CN");
  assert.equal(zh.querySelector("#shareBtn").textContent, "分享");
  assert.equal(en.documentElement.lang, "en");
  assert.equal(en.querySelector("#shareBtn").textContent, "Share");
  assert.match(en.querySelector("#toolPan").dataset.tip, /Pan/);
  const category = en.querySelector("[data-app-category]");
  assert.equal(category.options[2].textContent, "Image");
  assert.equal(category.options[2].value, "图片");
  assert.equal(en.querySelector("[data-interface-language]").value, "en");

  const { html, t, beforeSwitch } = english.window.OneShotI18n;
  const host = en.createElement("div");
  const userTitle = "保存";
  host.innerHTML = html`<button title="保存" data-token="保存">保存</button><strong>${userTitle}</strong>`;
  assert.equal(host.querySelector("button").textContent, "Save");
  assert.equal(host.querySelector("button").title, "Save");
  assert.equal(host.querySelector("button").dataset.token, "保存");
  assert.equal(host.querySelector("strong").textContent, userTitle);
  host.innerHTML = html`<button data-title="保存" data-label="保存"
    title = '保存' data-note='title="保存"'>${html`<span>保存</span>`}</button>
    <select name="mode"><option> 保存 </option><option value="保留">保存</option>
    <option>保存 ${userTitle}</option><option><span>保存</span></option></select>`;
  const button = host.querySelector("button");
  assert.equal(button.textContent, "Save");
  assert.equal(button.title, "Save");
  assert.equal(button.dataset.title, "保存");
  assert.equal(button.dataset.label, "保存");
  assert.equal(button.dataset.note, 'title="保存"');
  const dynamicOptions = host.querySelector("select").options;
  assert.equal(dynamicOptions[0].text.trim(), "Save");
  assert.equal(dynamicOptions[0].value, "保存");
  assert.equal(dynamicOptions[1].text, "Save");
  assert.equal(dynamicOptions[1].value, "保留");
  assert.equal(dynamicOptions[2].value, "保存 保存");
  assert.equal(dynamicOptions[3].value, "保存");
  const form = en.createElement("form");
  form.append(host.querySelector("select"));
  assert.equal(new english.window.FormData(form).get("mode"), "保存");
  assert.equal(t("{count} 次", { count: 3 }), "3 runs");
  let guarded = false;
  beforeSwitch(async () => { guarded = true; return false; });
  const selector = en.querySelector("[data-interface-language]");
  selector.value = "zh-CN";
  selector.dispatchEvent(new english.window.Event("change"));
  await wait();
  assert.equal(guarded, true);
  assert.equal(english.window.localStorage.getItem("oneshot.language"), "en");
  assert.equal(selector.value, "en");
  assert.match(en.querySelector("[data-language-status]").textContent, /Save or close/);
  const defaultPicker = zh.querySelector("[data-interface-language]");
  defaultPicker.value = "en";
  defaultPicker.dispatchEvent(new chinese.window.Event("change"));
  await wait();
  assert.equal(chinese.window.localStorage.getItem("oneshot.language"), "en");
  chinese.window.close();
  english.window.close();

  const login = page("login.html", "en", "login", async () => json({needs_setup: true}));
  await wait();
  assert.equal(login.window.document.title, "Sign in · OneShot");
  assert.equal(login.window.document.querySelector("#go").textContent, "Create administrator account");
  assert.equal(login.window.document.querySelector("#extra input").placeholder, "e.g. Alex");
  login.window.close();

  const displayName = "保存";
  const api = {
    "/api/me": {name: displayName, role: "admin"},
    "/api/admin/local": {gpu: {}, mem: {total: 100, available: 50}, disks: [], models: [], busy: {},
      services: {engine: {running: true, ready: true}, deepseek: {}, qwen: {}, kokoro: {}}},
  };
  const console = page("console.html", "en", "console#local", async url => {
    assert.ok(Object.hasOwn(api, url), url);
    return json(api[url]);
  });
  await wait();
  const admin = console.window.document;
  assert.equal(admin.querySelector("#main h1").textContent, "Local deployment");
  assert.equal(admin.querySelector(".svc b").textContent, "H3 engine");
  assert.equal(admin.querySelector(".svc .tag").textContent, "Running");
  assert.equal(admin.querySelector("#me b").textContent, displayName);
  console.window.close();

  const service = (id, kind, name, label, caps, group = "local") =>
    ({id, kind, name, label, caps, group, enabled:true, config:{}, secrets:{}});
  const h3 = service("local_h3", "local_h3", "本地 H3", "本地 H3（4090）", ["image","video"]);
  const whisper = service("whisper", "asr_compat", "本机 Faster Whisper", "OpenAI 兼容语音转写", ["asr"], "audio");
  const qwen = service("local_qwen", "local_qwen", "本地 Qwen", "本地 Qwen3.5-9B", ["text","vision"]);
  const custom = service("custom", "asr_compat", "保留中文名称", "OpenAI 兼容语音转写", ["asr"], "audio");
  const services = {
    caps:{ text:"文本（剧本、改写、扩写）", vision:"看图（反推、看图填写、拉片）",
      image:"生图 / 改图", asr:"语音转写（创作助手）" },
    catalog:{vidu:{label:"Vidu", group:"video", caps:["video"],
      models:{video:["viduq3-pro","viduq3-turbo"]},
      fields:[{k:"region",t:"地域",options:{cn:"中国（api.vidu.cn）",intl:"国际（api.vidu.com）"},default:"cn"},
        {k:"api_key",t:"API Key",secret:true}]}},
    providers:[h3,whisper,qwen,custom],
    routes:{text:[{provider_id:qwen.id,model:"qwen3.5-9b"},{provider_id:"remote",model:"text-model"}],
      vision:[{provider_id:qwen.id,model:"qwen3.5-9b"}], image:[{provider_id:h3.id,model:"h3-image"}],
      asr:[{provider_id:whisper.id,model:"whisper-1"}]},
  };
  for (const locale of ["en", "zh-CN"]) {
    let saved;
    const modelPage = page("console.html", locale, "console#services", async (url, options) => {
      if (url === "/api/admin/providers" && options.method === "POST") {
        saved = JSON.parse(options.body);
        return json({id:"vidu-test"});
      }
      if (url === "/api/admin/providers/vidu-test/test") {
        return json({detail:"Vidu API Key 有效，已查询账户积分"});
      }
      return json(url === "/api/admin/providers" ? services : api[url]);
    });
    await wait();
    const modelDOM = modelPage.window.document;
    const english = locale === "en";
    const text = selector => modelDOM.querySelector(selector).textContent.trim();
    assert.equal(text('[data-cap="text"] .hd .dim'), english ? "(scripts, rewrites, and expansion)" : "（剧本、改写、扩写）");
    assert.equal(text('[data-cap="text"] [data-i="0"] .no'), english ? "Default" : "默认");
    assert.equal(text('[data-cap="text"] [data-i="1"] .no'), english ? "Fallback 1" : "备用 1");
    assert.equal(text('[data-cap="text"] .faint'), english ? "Try fallback models in order if the default fails." : "默认失败时依次尝试备用");
    assert.equal(text('[data-cap="image"] option:checked'), english ? "Local H3" : "本地 H3");
    assert.equal(text('[data-cap="asr"] option:checked'), english ? "Local Faster Whisper" : "本机 Faster Whisper");
    assert.equal(text('[data-cap="asr"] option[value="custom"]'), "保留中文名称");
    assert.equal(text(".prov .faint"), english ? "Local H3 (4090)" : "本地 H3（4090）");
    assert.equal(modelDOM.querySelector('[data-cap="asr"] input').value, "whisper-1");
    modelDOM.querySelector("#addp").click();
    modelDOM.querySelector('.ci[data-k="vidu"]').click();
    const region = modelDOM.querySelector('select[data-f="region"]');
    assert.equal(region.options[1].textContent, english ? "International (api.vidu.com)" : "国际（api.vidu.com）");
    region.value = "intl";
    const key = modelDOM.querySelector('[data-f="api_key"]');
    assert.equal(key.type, "password");
    key.value = "fixture-vidu-key";
    modelDOM.querySelector('select[data-m="video"]').value = "viduq3-turbo";
    await modelDOM.querySelector("#psave").onclick();
    assert.equal(saved.config.region, "intl");
    assert.equal(saved.config.models.video, "viduq3-turbo");
    assert.equal(saved.secrets.api_key, "fixture-vidu-key");
    assert.match(text("#toast"), english ? /Vidu API key verified/ : /Vidu API Key 有效/);
    modelPage.window.close();
  }

  const directoryData = {
    "/api/me": {id:7, name:displayName, role:"admin"},
    "/api/samples": [{id:"sample0"}],
    "/api/admin/users": [],
    "/api/boards": [
      {id:"board1", name:"我的中文画布", owner:7, nodes:1, mtime:100, cover:"/media?ref=input%3Ah3studio%2Fstill.png", cover_kind:"image"},
      {id:"board2", name:"项目画布", owner:7, nodes:1, mtime:99, project:"project1", cover:"/media?ref=output%3Ah3studio%2Ffilm.mp4", cover_kind:"video"},
    ],
    "/api/canvas-projects": [{id:"project1", name:"我的中文项目"}],
    "/api/canvas-teams": [],
  };
  const directory = page("console.html", "en", "console#projects", async url => {
    assert.ok(Object.hasOwn(directoryData, url), url);
    return json(directoryData[url]);
  });
  await wait();
  const projects=directory.window.document;
  assert.equal(projects.querySelector("#directoryQuery").placeholder, "Search canvases and projects");
  assert.equal(projects.querySelector("#directoryScope option[value=all]").textContent, "All visible canvases");
  assert.equal(projects.querySelector("#directorySort option:checked").textContent, "Most recently updated");
  assert.equal(projects.querySelector("[data-directory-new=samples] b").textContent, "View examples");
  assert.equal(projects.querySelector("#directoryCount").textContent, "1 canvas · 1 project");
  assert.equal(projects.querySelector(".directory-folder-name").textContent, "我的中文项目");
  assert.equal(projects.querySelector(".directory-project .cv video").getAttribute("src"), directoryData["/api/boards"][1].cover+"#t=1");
  assert.equal(projects.querySelector('[data-board="board1"] .cv img').getAttribute("src"), directoryData["/api/boards"][0].cover);
  assert.equal(projects.querySelector(".pj .nm").textContent, "我的中文画布");
  assert.equal(projects.querySelector("[data-directory-action=rename]").textContent, "Rename");
  projects.querySelector("#directoryItems [data-directory-action=rename]").click();
  assert.equal(projects.querySelector("#mbox h3").textContent, "Rename canvas");
  assert.equal(projects.querySelector("#mbox input[name=name]").value, "我的中文画布");
  directory.window.close();

  for (const file of ["public-canvas.html", "shared-item.html", "showcase.html", "connect-agents.html", "events.html"]) {
    const publicPage = page(file, "en");
    const doc = publicPage.window.document;
    assert.equal(doc.documentElement.lang, "en", file);
    assert.equal(doc.querySelector("[data-interface-language]").getAttribute("aria-label"), "Interface language", file);
    assert.equal(doc.querySelectorAll("script:not([src])").length, 0, file);
    publicPage.window.close();
  }
}

run().then(() => console.log("Bilingual interface tests passed.")).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
