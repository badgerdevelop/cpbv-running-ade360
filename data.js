/* 잠근 data.json 을 이 기기에서 푼다(tools\phone_push.py 가 올림). 화면은 window.RunningData 만 쓴다. 가짜 자료는 mock.js */
(() => {
  "use strict";
  const PW = "run_pw", LAST = "run_last", bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const put = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 저장이 막힌 기기에서는 이번에만 씀 */ } };
  const fail = name => Object.assign(new Error(name), { name });
  let pw = get(PW), turn = 0;
  async function read(word) {
    let d;
    try { const r = await fetch("data.json?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw fail("LoadFailed"); d = await r.json(); }
    catch (e) { throw fail(navigator.onLine === false || e instanceof TypeError ? "Offline" : "LoadFailed"); }
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(word), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: bytes(d.salt), iterations: 200000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(d.iv) }, key, bytes(d.ct)))); }
    catch (e) { throw fail(e.name === "OperationError" ? "WrongPassword" : "LoadFailed"); }
  }
  async function open(word) { const t = turn, v = await read(word); if (t !== turn) throw fail("LoadFailed"); put(LAST, JSON.stringify(v)); return v; }
  window.RunningData = {
    hasKey: () => !!pw,
    unlock: async word => { const w = String(word).trim(), v = await open(w); pw = w; put(PW, w); return v; },
    load: () => pw ? open(pw) : Promise.reject(fail("WrongPassword")),
    cached: () => { try { return JSON.parse(get(LAST)); } catch { return null; } },
    lock: () => { turn++; pw = null; put(PW, null); put(LAST, null); },
  };
})();
