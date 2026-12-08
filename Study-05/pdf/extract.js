/* PdfExtractor - PDF 업로드 검증 + 브라우저 내 텍스트 추출 (pdf.js)
 * 전제: 전역 `pdfjsLib`(pdf.js)가 먼저 로드되어 있어야 한다. (build_pdf.mjs가 인라인 + worker 설정)
 * 선택: 전역 `PdfJsAssets.cmaps` = { "<파일명>.bcmap": base64 } 이면 file:// 에서도 CMap(한글 등)을 읽는다.
 * 오류: PdfError { name:'PdfError', code:'E1'..'E6'|'ABORT'|'E_LIB', userMessage(한국어), message }
 */
(function (root) {
  "use strict";

  var LIMITS = Object.freeze({
    MAX_BYTES: 20 * 1024 * 1024,   // 20MB
    MAX_PAGES: 100,
    MAX_CHARS: 300000,
    MIN_AVG_CHARS_PER_PAGE: 20     // 공백 제외 평균 < 20자/페이지 => 스캔본
  });

  var MESSAGES = {
    E1: "PDF 파일만 올릴 수 있어요.",
    E2: "파일이 손상되었거나 읽을 수 없어요.",
    E3: "비밀번호가 걸린 PDF는 지원하지 않아요. 해제 후 다시 올려주세요.",
    E4: "텍스트가 없는 스캔/이미지 PDF예요. OCR은 아직 지원하지 않아요.",
    E5: "내용이 비어 있어요.",
    E6_SIZE: "20MB 이하만 가능해요.",
    ABORT: "취소했어요.",
    E_LIB: "PDF 처리 모듈을 불러오지 못했어요. 페이지를 새로고침해 주세요."
  };

  function PdfError(code, userMessage, detail) {
    var e = new Error(detail || userMessage);
    e.name = code === "ABORT" ? "AbortError" : "PdfError";
    e.code = code;
    e.userMessage = userMessage;
    return e;
  }

  // ---- pdf.js 바이너리 데이터(CMap 등) 공급: file:// 에서는 fetch 불가하므로 인라인 데이터 사용 ----
  var cmapCache = {};
  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function InlineBinaryDataFactory(opts) { this.opts = opts || {}; }
  InlineBinaryDataFactory.prototype.fetch = function (arg) {
    var kind = arg && arg.kind, filename = arg && arg.filename;
    var assets = root.PdfJsAssets && root.PdfJsAssets.cmaps;
    if (kind === "cMapUrl" && assets && assets[filename]) {
      if (!cmapCache[filename]) cmapCache[filename] = b64ToBytes(assets[filename]);
      return Promise.resolve(cmapCache[filename]);
    }
    // 표준 폰트/wasm 등은 번들하지 않음 -> pdf.js가 경고 후 대체 처리(텍스트 추출엔 영향 거의 없음)
    return Promise.reject(new Error("asset not bundled: " + kind + "/" + filename));
  };

  function hasExt(name, ext) {
    return typeof name === "string" && name.toLowerCase().slice(-ext.length) === ext;
  }

  // ---- 검증 ----
  // 비동기: 헤더 바이트(%PDF-)를 읽어야 하므로 Promise 반환. 실패 시 reject(PdfError).
  async function validate(file) {
    if (!file || typeof file.size !== "number" || typeof file.slice !== "function") {
      throw PdfError("E1", MESSAGES.E1, "not a File");
    }
    var typeOk = file.type === "application/pdf" || hasExt(file.name, ".pdf");
    if (!typeOk) throw PdfError("E1", MESSAGES.E1, "bad extension/MIME: " + file.type);
    if (file.size === 0) throw PdfError("E5", MESSAGES.E5, "empty file");
    if (file.size > LIMITS.MAX_BYTES) throw PdfError("E6", MESSAGES.E6_SIZE, "file too large: " + file.size);
    var head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
    var s = "";
    for (var i = 0; i < head.length; i++) s += String.fromCharCode(head[i]);
    if (s.indexOf("%PDF-") === -1) throw PdfError("E1", MESSAGES.E1, "missing %PDF- header");
    return true;
  }

  // ---- 텍스트 조립 ----
  function pageToText(items) {
    var out = "", prevY = null, lastSize = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (typeof it.str !== "string") continue;
      var y = it.transform ? it.transform[5] : null;
      var size = it.height || (it.transform ? Math.abs(it.transform[3]) : 0) || lastSize;
      // EOL 표시가 없어도 y가 크게 바뀌면 줄바꿈(PDF 생성기별 차이 보정)
      if (prevY !== null && y !== null && out && out.charAt(out.length - 1) !== "\n" &&
          Math.abs(y - prevY) > Math.max(size, lastSize) * 0.6 && it.str !== "") {
        out += "\n";
      }
      out += it.str;
      if (it.hasEOL) out += "\n";
      if (it.str !== "") { if (y !== null) prevY = y; lastSize = size || lastSize; }
    }
    return cleanText(out);
  }

  function cleanText(t) {
    return t
      .replace(/\u0000/g, "")
      .replace(/[ \t  - 　]+/g, " ")
      .replace(/(\p{L})-[ ]*\n[ ]*(\p{Ll})/gu, "$1$2")   // 하이픈 줄바꿈 결합
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function mapLoadError(err) {
    var name = (err && err.name) || "";
    var msg = (err && err.message) || "";
    if (name === "PasswordException" || /password/i.test(msg) && /no password|incorrect password/i.test(msg)) {
      return PdfError("E3", MESSAGES.E3, msg);
    }
    if (name === "AbortException") return PdfError("ABORT", MESSAGES.ABORT, msg);
    // InvalidPDFException / MissingPDFException / FormatError / UnknownErrorException 등
    return PdfError("E2", MESSAGES.E2, name + ": " + msg);
  }

  function nonWsLen(s) { return s.replace(/\s/g, "").length; }

  async function pagesHaveImages(doc, count) {
    try {
      var OPS = root.pdfjsLib.OPS || {};
      var img = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintJpegXObject];
      for (var p = 1; p <= count; p++) {
        var page = await doc.getPage(p);
        var ol = await page.getOperatorList();
        for (var i = 0; i < ol.fnArray.length; i++) if (img.indexOf(ol.fnArray[i]) !== -1) return true;
      }
    } catch (e) { /* 판별 실패 시 빈 문서로 취급 */ }
    return false;
  }

  /**
   * extractText(file, { onProgress(page,total), signal, throwOnImageOnly=true })
   * -> { text, pages, pagesProcessed, pageTexts[], charCount, truncated, imageOnly }
   *   pages: 문서 전체 페이지 수, pageTexts: 처리된 페이지별 텍스트(truncated면 마지막 페이지는 잘릴 수 있음)
   */
  async function extractText(file, opts) {
    opts = opts || {};
    var signal = opts.signal, onProgress = opts.onProgress;
    var throwOnImageOnly = opts.throwOnImageOnly !== false;
    var lib = root.pdfjsLib;
    if (!lib || typeof lib.getDocument !== "function") throw PdfError("E_LIB", MESSAGES.E_LIB, "pdfjsLib missing");

    function checkAbort() { if (signal && signal.aborted) throw PdfError("ABORT", MESSAGES.ABORT); }
    checkAbort();
    await validate(file);
    checkAbort();

    var data;
    try { data = new Uint8Array(await file.arrayBuffer()); }
    catch (e) { throw PdfError("E2", MESSAGES.E2, "read failed: " + e.message); }
    checkAbort();

    var params = {
      data: data,
      isEvalSupported: false,
      useWorkerFetch: false,
      useSystemFonts: false,
      useWasm: false,
      disableWorkerRendering: true,       // 렌더 워커 불필요(텍스트만 추출)
      cMapUrl: "./cmaps/", cMapPacked: true,
      standardFontDataUrl: "./standard_fonts/",
      BinaryDataFactory: InlineBinaryDataFactory,
      verbosity: 0
    };
    // 전용 Worker(Blob URL, file:// 호환). 만들 수 없으면 pdf.js 기본 동작(워커/가짜 워커)에 맡긴다.
    var rawWorker = null, pdfWorker = null, workerFailed = false, task, failSignal;
    var failPromise = new Promise(function (res) { failSignal = res; });
    var onAbort = function () { try { task.destroy(); } catch (e) {} };
    function dropWorker() {
      try { if (pdfWorker) pdfWorker.destroy(); } catch (e) {}
      try { if (rawWorker) rawWorker.terminate(); } catch (e) {}
      rawWorker = null; pdfWorker = null; delete params.worker;
    }
    if (typeof root.PdfJsWorkerFactory === "function" && lib.PDFWorker) {
      try {
        rawWorker = root.PdfJsWorkerFactory();
        // 워커 로드 실패 시 멈추지 않도록: 오류 이벤트 -> 로딩 중단 -> 아래에서 기본(가짜 워커) 경로로 1회 재시도
        rawWorker.addEventListener("error", function () { workerFailed = true; failSignal("worker-failed"); try { task.destroy(); } catch (e) {} });
        pdfWorker = new lib.PDFWorker({ port: rawWorker }); params.worker = pdfWorker;
      } catch (e) { dropWorker(); }
    }
    params.data = data.slice();   // 워커로 transfer 되므로 사본 전달(폴백 재시도용 원본 유지)
    task = lib.getDocument(params);
    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    var doc = null;
    try {
      try {
        var first = await Promise.race([task.promise, failPromise]);
        if (first === "worker-failed") throw new Error("worker failed");
        doc = first;
      }
      catch (e) {
        if (signal && signal.aborted) throw PdfError("ABORT", MESSAGES.ABORT);
        if (!workerFailed) throw mapLoadError(e);
        dropWorker();                                   // 워커 사용 불가 -> 메인 스레드 폴백(느리지만 동작)
        params.data = data.slice(); task = lib.getDocument(params);
        try { doc = await task.promise; }
        catch (e2) { if (signal && signal.aborted) throw PdfError("ABORT", MESSAGES.ABORT); throw mapLoadError(e2); }
      }

      var total = doc.numPages;
      if (!total) throw PdfError("E5", MESSAGES.E5, "0 pages");
      if (total > LIMITS.MAX_PAGES) {
        throw PdfError("E6", "최대 " + LIMITS.MAX_PAGES + "페이지까지 지원해요(현재 " + total + "페이지).", "too many pages: " + total);
      }

      var pageTexts = [], charCount = 0, nonWs = 0, truncated = false, processed = 0;
      var SEP = "\n\n";
      for (var p = 1; p <= total; p++) {
        checkAbort();
        var txt;
        try {
          var page = await doc.getPage(p);
          var content = await page.getTextContent();
          txt = pageToText(content.items);
          page.cleanup();
        } catch (e) {
          if (signal && signal.aborted) throw PdfError("ABORT", MESSAGES.ABORT);
          if (e && e.code && e.userMessage) throw e;
          throw mapLoadError(e);
        }
        checkAbort();
        processed = p;
        nonWs += nonWsLen(txt);
        var add = txt.length + (pageTexts.length ? SEP.length : 0);
        if (charCount + add > LIMITS.MAX_CHARS) {
          var room = LIMITS.MAX_CHARS - charCount - (pageTexts.length ? SEP.length : 0);
          if (room > 0) { pageTexts.push(txt.slice(0, room)); charCount += room + (pageTexts.length > 1 ? SEP.length : 0); }
          truncated = true;
          if (onProgress) onProgress(p, total);
          break;
        }
        pageTexts.push(txt);
        charCount += add;
        if (onProgress) onProgress(p, total);
      }

      // 스캔/빈 문서 판정 (잘린 경우는 이미 충분한 텍스트가 있으므로 건너뜀)
      var imageOnly = false;
      if (!truncated) {
        if (nonWs === 0) {
          var hasImg = await pagesHaveImages(doc, Math.min(total, 3));
          if (!hasImg) throw PdfError("E5", MESSAGES.E5, "no text");
          imageOnly = true;
        } else if (nonWs / total < LIMITS.MIN_AVG_CHARS_PER_PAGE) {
          imageOnly = true;
        }
        if (imageOnly && throwOnImageOnly) throw PdfError("E4", MESSAGES.E4, "avg chars/page=" + (nonWs / total).toFixed(1));
      }

      var fullText = pageTexts.join(SEP);
      return {
        text: fullText, pages: total, pagesProcessed: processed,
        pageTexts: pageTexts, charCount: fullText.length, truncated: truncated, imageOnly: imageOnly
      };
    } finally {
      if (signal) signal.removeEventListener("abort", onAbort);
      try { if (doc) await doc.destroy(); else await task.destroy(); } catch (e) {}
      dropWorker();
    }
  }

  var api = { LIMITS: LIMITS, validate: validate, extractText: extractText, PdfError: PdfError };
  root.PdfExtractor = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
