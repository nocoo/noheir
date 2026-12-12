export type EnvironmentMode = "demo" | "e2e" | "prod";
export type LocalEnvironment = {
  id: string;
  mode: EnvironmentMode;
  locked: boolean;
  visible: boolean;
};

const PREF_KEY = "noheir:environment-mode";
const INST_KEY = "noheir:environment-instance";
let environment: LocalEnvironment | null = null;
let dirty = false;
let selectable = false;
export const canSelectEnvironment = () => selectable;
export const currentEnvironment = () => environment;

function read(store: "localStorage" | "sessionStorage", key: string) {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}
function write(store: "localStorage" | "sessionStorage", key: string, value: string) {
  try {
    window[store].setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

async function postEnvironment(body: Record<string, unknown>) {
  const res = await fetch("/__local/environment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data as LocalEnvironment;
}

function applyAndReload(next: LocalEnvironment) {
  write("localStorage", PREF_KEY, next.mode);
  if (write("sessionStorage", INST_KEY, next.id)) window.location.assign("/");
  else {
    window.history.replaceState(null, "", `/#noheir-instance=${encodeURIComponent(next.id)}`);
    window.location.reload();
  }
}

export async function initializeEnvironment() {
  const res = await fetch("/__local/environment", { cache: "no-store" });
  if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) return;
  const config = await res.json();
  if (config.protocol !== "noheir-local-v1") return;
  selectable = config.visible && !config.locked;
  const handoff = new URLSearchParams(window.location.hash.slice(1)).get("noheir-instance");
  const selection = config.locked
    ? {}
    : {
        mode: read("localStorage", PREF_KEY),
        instance: handoff ?? read("sessionStorage", INST_KEY),
      };
  environment = await postEnvironment({ action: "start", ...selection });
  if (handoff && !config.locked)
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  if (environment && !environment.locked) write("sessionStorage", INST_KEY, environment.id);
  document.addEventListener("input", () => {
    dirty = true;
  });
  document.addEventListener("change", (e) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement
    )
      dirty = true;
  });
}

export function environmentFetch(input: string, init?: RequestInit) {
  if (!environment) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set("x-noheir-instance", environment.id);
  return fetch(input, { ...init, headers });
}

export async function switchEnvironment(mode: EnvironmentMode) {
  if (!environment || environment.locked || environment.mode === mode) return;
  if (
    (dirty || document.querySelector('[role="dialog"]:not([data-slot="sidebar-drawer"])')) &&
    !window.confirm("丢弃未保存的修改并切换环境？")
  )
    return;
  applyAndReload(await postEnvironment({ action: "switch", mode, instance: environment.id }));
}

export async function selectInitialEnvironment(mode: EnvironmentMode) {
  if (!selectable) return;
  applyAndReload(await postEnvironment({ action: "select", mode }));
}
