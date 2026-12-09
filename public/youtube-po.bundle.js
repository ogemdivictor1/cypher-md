// node_modules/bgutils-js/dist/utils/constants.js
var GOOG_BASE_URL = "https://jnn-pa.googleapis.com";
var YT_BASE_URL = "https://www.youtube.com";
var GOOG_API_KEY = "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
var USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36(KHTML, like Gecko)";

// node_modules/bgutils-js/dist/utils/helpers.js
var base64urlCharRegex = /[-_.]/g;
var base64urlToBase64Map = {
  "-": "+",
  _: "/",
  ".": "="
};
var DeferredPromise = class {
  promise;
  resolve;
  reject;
  constructor() {
    this.promise = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
};
var BgError = class extends TypeError {
  info;
  constructor(message, info) {
    super(message);
    this.name = "BgError";
    if (info)
      this.info = info;
  }
};
function base64ToU8(base64) {
  let base64Mod;
  if (base64urlCharRegex.test(base64)) {
    base64Mod = base64.replace(base64urlCharRegex, function(match) {
      return base64urlToBase64Map[match];
    });
  } else {
    base64Mod = base64;
  }
  base64Mod = atob(base64Mod);
  return new Uint8Array([...base64Mod].map((char) => char.charCodeAt(0)));
}
function u8ToBase64(u8, base64url = false) {
  const result = btoa(String.fromCharCode(...u8));
  if (base64url) {
    return result.replace(/\+/g, "-").replace(/\//g, "_");
  }
  return result;
}
function isBrowser() {
  const isBrowser2 = typeof window !== "undefined" && typeof window.document !== "undefined" && typeof window.document.createElement !== "undefined" && typeof window.HTMLElement !== "undefined" && typeof window.navigator !== "undefined" && typeof window.getComputedStyle === "function" && typeof window.requestAnimationFrame === "function" && typeof window.matchMedia === "function";
  const hasValidWindow = Object.getOwnPropertyDescriptor(globalThis, "window")?.get?.toString().includes("[native code]") ?? false;
  return isBrowser2 && hasValidWindow;
}
function getHeaders() {
  const headers = {
    "content-type": "application/json+protobuf",
    "x-goog-api-key": GOOG_API_KEY,
    "x-user-agent": "grpc-web-javascript/0.1"
  };
  if (!isBrowser()) {
    headers["user-agent"] = USER_AGENT;
  }
  return headers;
}
function buildURL(endpointName, useYouTubeAPI) {
  return `${useYouTubeAPI ? YT_BASE_URL : GOOG_BASE_URL}/${useYouTubeAPI ? "api/jnn/v1" : "$rpc/google.internal.waa.v1.Waa"}/${endpointName}`;
}

// node_modules/bgutils-js/dist/utils/EventEmitterLike.js
var EventEmitterLike = class {
  #listeners = /* @__PURE__ */ new Map();
  #onceWrappers = /* @__PURE__ */ new Map();
  emit(type, ...args) {
    const listeners = this.#listeners.get(type);
    if (!listeners || listeners.size === 0)
      return;
    for (const listener of [...listeners]) {
      listener(...args);
    }
  }
  on(type, listener) {
    let listeners = this.#listeners.get(type);
    if (!listeners) {
      listeners = /* @__PURE__ */ new Set();
      this.#listeners.set(type, listeners);
    }
    listeners.add(listener);
  }
  once(type, listener) {
    const wrapper = (...args) => {
      this.off(type, listener);
      listener(...args);
    };
    let wrappersByType = this.#onceWrappers.get(listener);
    if (!wrappersByType) {
      wrappersByType = /* @__PURE__ */ new Map();
      this.#onceWrappers.set(listener, wrappersByType);
    }
    wrappersByType.set(type, wrapper);
    this.on(type, wrapper);
  }
  off(type, listener) {
    const listeners = this.#listeners.get(type);
    if (!listeners)
      return;
    let target = listener;
    const wrappersByType = this.#onceWrappers.get(listener);
    if (wrappersByType) {
      const onceWrapper = wrappersByType.get(type);
      if (onceWrapper) {
        target = onceWrapper;
        wrappersByType.delete(type);
        if (wrappersByType.size === 0)
          this.#onceWrappers.delete(listener);
      }
    }
    listeners.delete(target);
    if (listeners.size === 0)
      this.#listeners.delete(type);
  }
  removeAllListeners(type) {
    if (!type) {
      this.#listeners.clear();
      this.#onceWrappers.clear();
      return;
    }
    this.#listeners.delete(type);
    for (const [listener, wrappersByType] of this.#onceWrappers.entries()) {
      wrappersByType.delete(type);
      if (wrappersByType.size === 0)
        this.#onceWrappers.delete(listener);
    }
  }
};

// node_modules/bgutils-js/dist/core/BotGuardClient.js
var BotGuardClient = class _BotGuardClient extends EventEmitterLike {
  vm;
  program;
  userInteractionElement;
  syncSnapshotFunction;
  deferredVmFunctions = new DeferredPromise();
  defaultTimeout = 3e3;
  on(type, listener) {
    super.on(type, listener);
  }
  off(type, listener) {
    super.off(type, listener);
  }
  constructor(options) {
    super();
    if (!options.globalObject || !options.globalName || !options.program) {
      throw new BgError("Invalid options", { options });
    }
    this.userInteractionElement = options.userInteractionElement;
    this.vm = options.globalObject[options.globalName];
    this.program = options.program;
  }
  /**
   * Factory method to create and load a BotGuardClient instance.
   * @param options - Configuration options for the BotGuardClient.
   * @returns A loaded BotGuardClient instance.
   */
  static async create(options) {
    return await new _BotGuardClient(options).load();
  }
  async load() {
    if (!this.vm)
      throw new BgError("EGOU: BotGuard unavailable");
    if (!this.vm.a)
      throw new BgError("ELIU: BotGuard initialization function unavailable");
    const vmSetupCallback = (asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction) => {
      this.deferredVmFunctions.resolve({
        asyncSnapshotFunction,
        shutdownFunction,
        passEventFunction,
        checkCameraFunction
      });
    };
    const logEvent = (event, elapsedTime) => {
      this.emit("record-bg-event", { event, elapsedTime });
    };
    const incrementClientErrorCount = (errorCode) => {
      this.emit("increment-client-error-count", { errorCode });
    };
    const recordPayloadSize = (payloadSize) => {
      this.emit("record-payload-size", { payloadSize });
    };
    const recordLatency = (latency, et) => {
      this.emit("record-latency", { latency, et });
    };
    const incrementEventCount = (event) => {
      this.emit("increment-bg-event-count", { event });
    };
    const loggerFunctions = [
      logEvent,
      incrementClientErrorCount,
      recordPayloadSize,
      recordLatency,
      incrementEventCount
    ];
    const vmTelemetryCallback = (latency, eventFlag1, eventFlag2) => {
      let event = "k";
      if (eventFlag1) {
        event = "h";
      } else if (eventFlag2) {
        event = "u";
      }
      incrementEventCount(event);
      logEvent(event, latency);
    };
    try {
      this.syncSnapshotFunction = await this.vm.a(this.program, vmSetupCallback, true, this.userInteractionElement, vmTelemetryCallback, [[], []], void 0, false, loggerFunctions)?.[0];
    } catch (error) {
      throw new BgError("Could not load program", { error });
    }
    return this;
  }
  /**
   * Calls a VM function with a timeout.
   * @param vmFunctionName - The name of the VM function to execute.
   * @param timeout - The timeout in milliseconds.
   * @param args - The arguments to pass to the VM function.
   */
  async execute(vmFunctionName, timeout, ...args) {
    return await Promise.race([
      (async () => {
        const vmFunctions = await this.deferredVmFunctions.promise;
        const vmFunction = vmFunctions[vmFunctionName];
        if (!vmFunction)
          throw new BgError(`${vmFunctionName} function not found`);
        return vmFunction(...args);
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new BgError("VM operation timed out")), timeout))
    ]);
  }
  /**
   * Takes a snapshot asynchronously.
   * @returns The snapshot result.
   * @example
   * ```ts
   * const result = await botguard.snapshot({
   *   contentBinding: {
   *     c: "a=6&a2=10&b=SZWDwKVIuixOp7Y4euGTgwckbJA&c=1729143849&d=1&t=7200&c1a=1&c6a=1&c6b=1&hh=HrMb5mRWTyxGJphDr0nW2Oxonh0_wl2BDqWuLHyeKLo",
   *     e: "ENGAGEMENT_TYPE_VIDEO_LIKE",
   *     encryptedVideoId: "P-vC09ZJcnM"
   *    }
   * });
   *
   * console.log(result);
   * ```
   */
  async snapshot(args, timeout = this.defaultTimeout) {
    return await new Promise(async (resolve, reject) => {
      await this.execute("asyncSnapshotFunction", timeout, (response) => resolve(response), [
        args.contentBinding,
        args.signedTimestamp,
        args.webPoSignalOutput,
        args.skipPrivacyBuffer
      ]).catch(reject);
    });
  }
  /**
   * Passes an event to the VM.
   */
  async passEvent(args, timeout = this.defaultTimeout) {
    return this.execute("passEventFunction", timeout, args);
  }
  /**
   * Checks the "camera".
   */
  async checkCamera(args, timeout = this.defaultTimeout) {
    return this.execute("checkCameraFunction", timeout, args);
  }
  /**
   * Shuts down the VM. Once called, the VM is no longer usable.
   */
  async shutdown(timeout = this.defaultTimeout) {
    return this.execute("shutdownFunction", timeout);
  }
  /**
   * Takes a snapshot synchronously.
   * @returns The snapshot result.
   */
  async snapshotSynchronous(args) {
    if (!this.syncSnapshotFunction)
      throw new BgError("Synchronous snapshot function not found");
    return this.syncSnapshotFunction([
      args.contentBinding,
      args.signedTimestamp,
      args.webPoSignalOutput,
      args.skipPrivacyBuffer
    ]);
  }
};

// node_modules/bgutils-js/dist/core/ChallengeFetcher.js
async function getChallenge(config) {
  const { requestKey, interpreterHash, fetchFunction, useYouTubeAPI } = config;
  if (!fetchFunction)
    throw new BgError("No fetch function provided");
  if (!requestKey)
    throw new BgError("No request key provided");
  const payload = [requestKey];
  if (interpreterHash)
    payload.push(interpreterHash);
  const response = await fetchFunction(buildURL("Create", useYouTubeAPI), {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify(payload)
  });
  if (!response.ok)
    throw new BgError("Failed to fetch challenge", { status: response.status });
  const rawData = await response.json();
  return parseChallengeData(rawData);
}
function parseChallengeData(rawData) {
  let challengeData = [];
  if (rawData.length > 1 && typeof rawData[1] === "string") {
    const descrambled = descrambleChallenge(rawData[1]);
    challengeData = JSON.parse(descrambled || "[]");
  } else if (rawData.length && typeof rawData[0] === "object") {
    challengeData = rawData[0];
  }
  const [messageId, wrappedScript, wrappedUrl, interpreterHash, program, globalName, , clientExperimentsStateBlob] = challengeData;
  const privateDoNotAccessOrElseSafeScriptWrappedValue = Array.isArray(wrappedScript) ? wrappedScript.find((value) => value && typeof value === "string") : void 0;
  const privateDoNotAccessOrElseTrustedResourceUrlWrappedValue = Array.isArray(wrappedUrl) ? wrappedUrl.find((value) => value && typeof value === "string") : void 0;
  const clientSideBgChallenge = {
    messageId,
    interpreterHash,
    program,
    globalName,
    clientExperimentsStateBlob
  };
  if (privateDoNotAccessOrElseSafeScriptWrappedValue) {
    clientSideBgChallenge.interpreterJavascript = {
      privateDoNotAccessOrElseSafeScriptWrappedValue
    };
  }
  if (privateDoNotAccessOrElseTrustedResourceUrlWrappedValue) {
    clientSideBgChallenge.interpreterUrl = {
      privateDoNotAccessOrElseTrustedResourceUrlWrappedValue
    };
  }
  return clientSideBgChallenge;
}
function descrambleChallenge(scrambledChallenge) {
  const buffer = base64ToU8(scrambledChallenge);
  if (buffer.length)
    return new TextDecoder().decode(buffer.map((b) => b + 97));
}

// node_modules/bgutils-js/dist/core/WebPoMinter.js
var WebPoMinter = class _WebPoMinter {
  mintCallback;
  constructor(mintCallback) {
    this.mintCallback = mintCallback;
  }
  /**
   * Factory method to create a WebPoMinter instance.
   * @param integrityTokenResponse - The integrity token response object.
   * @param webPoSignalOutput - The output array containing the minter function.
   */
  static async create(integrityTokenResponse, webPoSignalOutput) {
    const getMinter = webPoSignalOutput[0];
    if (!getMinter)
      throw new BgError("PMD:Undefined");
    if (!integrityTokenResponse.integrityToken)
      throw new BgError("No integrity token provided", { integrityTokenResponse });
    const mintCallback = await getMinter(base64ToU8(integrityTokenResponse.integrityToken));
    if (!(mintCallback instanceof Function))
      throw new BgError("APF:Failed");
    return new _WebPoMinter(mintCallback);
  }
  /**
   * Mints a proof and returns it as a web-safe base64 string.
   * @param contentBinding - A Visitor ID, Video ID, or Data Sync ID.
   */
  async mintAsWebsafeString(contentBinding) {
    return u8ToBase64(await this.mint(contentBinding), true);
  }
  /**
   * Mints a proof and returns it as a Uint8Array.
   * @param contentBinding - A Visitor ID, Video ID, or Data Sync ID.
   */
  async mint(contentBinding) {
    const result = await this.mintCallback(new TextEncoder().encode(contentBinding));
    if (!result)
      throw new BgError("YNJ:Undefined");
    if (!(result instanceof Uint8Array))
      throw new BgError("ODM:Invalid");
    return result;
  }
};

// poc/youtube-po.browser.js
var REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";
var minter = null;
var visitorData = null;
var expiresAt = 0;
var mintingSession = null;
function safeSnippet(value, limit = 200) {
  return String(value || "").replace(/\s+/g, " ").slice(0, limit) || "<empty>";
}
function describeChallenge(challenge) {
  const script = challenge?.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
  const hash = challenge?.interpreterHash;
  return {
    hasChallenge: Boolean(challenge),
    programType: typeof challenge?.program,
    programLength: typeof challenge?.program === "string" ? challenge.program.length : 0,
    globalName: challenge?.globalName || null,
    globalNameLength: typeof challenge?.globalName === "string" ? challenge.globalName.length : 0,
    scriptType: typeof script,
    scriptLength: typeof script === "string" ? script.length : 0,
    hashType: typeof hash,
    hashLength: typeof hash === "string" ? hash.length : 0
  };
}
function describeIntegrity(data) {
  if (Array.isArray(data)) {
    return {
      kind: "array",
      length: data.length,
      tokenType: typeof data[0],
      tokenLength: typeof data[0] === "string" ? data[0].length : 0,
      ttlType: typeof data[1],
      mintType: typeof data[2],
      fallback: Boolean(data[3])
    };
  }
  if (data && typeof data === "object") return { kind: "object", keys: Object.keys(data).slice(0, 10) };
  return { kind: typeof data, isNull: data === null };
}
async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    let detail = "";
    try {
      const data = await res.json();
      detail = data?.error || "";
    } catch (_) {
    }
    throw new Error(`${url} failed with HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }
  return res.json();
}
async function report(stage, err, detail = "") {
  const message = err instanceof Error ? err.message : String(err);
  const suffix = detail ? ` detail=${detail}` : "";
  console.warn(`[CYPHER-PO] ${stage}: ${message}${suffix}`);
  try {
    await postJson("/api/youtube/po-diagnostic", { stage, message, detail });
  } catch (_) {
  }
}
async function mintSession() {
  if (mintingSession) return mintingSession;
  mintingSession = (async () => {
    const sessionRes = await fetch("/api/youtube/po-challenge");
    const session = await sessionRes.json();
    if (!sessionRes.ok || session.error) {
      throw new Error(`session status=${sessionRes.status} error=${session.error || "<none>"}`);
    }
    visitorData = session.visitorData;
    if (!visitorData) throw new Error("No YouTube visitor data");
    console.log(`[CYPHER-PO] session visitorDataLength=${visitorData.length}`);
    const challenge = await getChallenge({
      requestKey: REQUEST_KEY,
      fetchFunction: (...args) => fetch(...args)
    });
    const challengeShape = describeChallenge(challenge);
    console.log(`[CYPHER-PO] challenge ${JSON.stringify(challengeShape)}`);
    const script = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (!script) {
      throw new Error(`BotGuard challenge has no interpreter script; shape=${JSON.stringify(challengeShape)}`);
    }
    if (!challenge.program || !challenge.globalName) {
      throw new Error(`BotGuard challenge missing program or globalName; shape=${JSON.stringify(challengeShape)}`);
    }
    const scriptId = challenge.interpreterHash || "botguard-interpreter";
    if (!document.getElementById(scriptId)) {
      const scriptEl = document.createElement("script");
      scriptEl.id = scriptId;
      scriptEl.type = "text/javascript";
      scriptEl.textContent = script;
      document.head.appendChild(scriptEl);
    }
    if (!window[challenge.globalName]) {
      throw new Error(`BotGuard interpreter unavailable globalName=${challenge.globalName} shape=${JSON.stringify(challengeShape)}`);
    }
    const botguard = await BotGuardClient.create({
      program: challenge.program,
      globalName: challenge.globalName,
      globalObject: window
    });
    const webPoSignalOutput = [];
    const response = await botguard.snapshot({ webPoSignalOutput });
    if (!response) throw new Error("BotGuard returned an empty response");
    console.log(`[CYPHER-PO] snapshot responseType=${typeof response} responseLength=${typeof response === "string" ? response.length : 0}`);
    const url = buildURL("GenerateIT");
    const res = await fetch(url, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify([REQUEST_KEY, response])
    });
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`GenerateIT url=${url} status=${res.status} body=${safeSnippet(raw)}`);
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      throw new Error(`GenerateIT url=${url} status=${res.status} invalid-json=${err.message} body=${safeSnippet(raw)}`);
    }
    const integrityShape = describeIntegrity(data);
    console.log(`[CYPHER-PO] GenerateIT url=${url} status=${res.status} shape=${JSON.stringify(integrityShape)}`);
    if (!data?.[0]) {
      throw new Error(`GenerateIT no token url=${url} status=${res.status} shape=${JSON.stringify(integrityShape)}`);
    }
    minter = await WebPoMinter.create({
      integrityToken: data[0],
      estimatedTtlSecs: data[1],
      mintRefreshThreshold: data[2],
      websafeFallbackToken: data[3]
    }, webPoSignalOutput);
    const lifetimeSecs = Math.max(
      600,
      (Number(data[1]) || 21600) - (Number(data[2]) || 0) - 300
    );
    expiresAt = Date.now() + lifetimeSecs * 1e3;
    const token = await minter.mintAsWebsafeString(visitorData);
    await postJson("/api/youtube/po-token", { token, expires: expiresAt });
    console.log(`[CYPHER-PO] session token minted expiresInSecs=${lifetimeSecs}`);
    return token;
  })().catch(async (err) => {
    await report("mintSession", err);
    throw err;
  }).finally(() => {
    mintingSession = null;
  });
  return mintingSession;
}
async function mintBinding(binding) {
  if (!minter || expiresAt <= Date.now()) await mintSession();
  const token = await minter.mintAsWebsafeString(binding);
  await postJson("/api/youtube/po-token", { token, binding, expires: expiresAt });
  console.log(`[CYPHER-PO] binding token minted bindingLength=${binding.length}`);
  return token;
}
async function poll() {
  try {
    if (!minter || expiresAt <= Date.now()) await mintSession();
    const pending = await (await fetch("/api/youtube/po-request")).json();
    for (const binding of pending.bindings || []) {
      await mintBinding(binding);
    }
  } catch (err) {
    await report("poll", err);
  }
}
window.CypherYouTubePO = { mintSession, mintBinding, poll };
setTimeout(() => mintSession().catch(() => {
}), 1500);
setInterval(poll, 3e3);
setInterval(() => mintSession().catch(() => {
}), 45 * 60 * 1e3);
