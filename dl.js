/* =====================================================================
 * TikGram ID — dl.js
 * Helper download media dengan dukungan penuh iPhone/iPad.
 *
 * MENGAPA PERLU FILE INI:
 * Di iOS Safari, atribut <a download> untuk URL eksternal DIABAIKAN —
 * media hanya terbuka di tab dan tidak pernah masuk ke Photos/Galeri.
 * Satu-satunya cara andal menyimpan ke Galeri di iPhone adalah lewat
 * menu share native: fetch file menjadi Blob -> navigator.share() ->
 * user ketuk «Save Video» / «Save Image» -> tersimpan ke Photos.
 *
 * Kabar baik (terverifikasi Des 2026): CDN Instagram (scontent-*.cdninstagram.com)
 * dan TikTok (*tiktokcdn*.com) mengirim header CORS "Access-Control-Allow-Origin: *",
 * jadi fetch langsung dari browser berhasil TANPA backend apa pun.
 *
 * PROXY di bawah bersifat OPSIONAL — cadangan bila suatu saat CDN mengubah
 * policy CORS-nya (deploy Cloudflare Worker gratis, lihat proxy/DEPLOY.md).
 * Jika semua fetch gagal, aplikasi membuka media di tab sebagai fallback
 * (tekan-tahan -> Save Video).
 * ===================================================================== */

const TG = (() => {
  "use strict";

  /* ================= KONFIGURASI (opsional) =================
   * URL proxy Cloudflare Worker kamu (lihat proxy/DEPLOY.md).
   * Contoh: "https://tikgram-proxy.namaakun.workers.dev"
   * BIARKAN KOSONG ("") — CDN IG/TikTok saat ini mengizinkan fetch
   * langsung. Isi hanya bila fetch langsung someday diblokir CDN.
   * ========================================================== */
  const PROXY = "";

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const blobCache = new Map();   // url -> Blob (ketukan kedua lebih cepat)
  const shareFails = new Map();  // url -> jumlah gagal share

  /* ---------- Toast ---------- */
  function toast(msg, ms = 6000) {
    let t = document.getElementById("tg-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "tg-toast";
      t.style.cssText =
        "position:fixed;left:50%;bottom:24px;transform:translateX(-50%) translateY(20px);" +
        "background:rgba(17,17,17,.96);color:#fff;padding:12px 18px;border-radius:12px;" +
        "font-size:13px;line-height:1.45;max-width:88%;box-sizing:border-box;opacity:0;" +
        "transition:opacity .25s,transform .25s;z-index:99999;text-align:center;" +
        "box-shadow:0 6px 24px rgba(0,0,0,.35);font-family:'Segoe UI',sans-serif;";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    requestAnimationFrame(() => {
      t.style.opacity = "1";
      t.style.transform = "translateX(-50%) translateY(0)";
    });
    clearTimeout(t._timer);
    t._timer = setTimeout(() => {
      t.style.opacity = "0";
      t.style.transform = "translateX(-50%) translateY(20px)";
    }, ms);
  }

  /* ---------- Fetch media: langsung -> proxy ---------- */
  async function fetchMedia(url, onProgress) {
    const candidates = [url];
    if (PROXY) candidates.push(PROXY.replace(/\/+$/, "") + "/?url=" + encodeURIComponent(url));

    let lastErr = null;
    for (const target of candidates) {
      try {
        const res = await fetch(target, { mode: "cors", referrerPolicy: "no-referrer" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const total = Number(res.headers.get("Content-Length") || 0);
        if (!res.body || !total || !res.body.getReader) {
          onProgress && onProgress(-1);
          const b = await res.blob();
          if (!b.size) throw new Error("Blob kosong");
          return b;
        }
        const reader = res.body.getReader();
        const chunks = [];
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          onProgress && onProgress(received / total);
        }
        const blob = new Blob(chunks, {
          type: res.headers.get("Content-Type") || "application/octet-stream",
        });
        if (!blob.size) throw new Error("Blob kosong");
        return blob;
      } catch (e) {
        lastErr = e; // coba kandidat berikutnya
      }
    }
    throw lastErr || new Error("Gagal memuat media");
  }

  /* ---------- Simpan: desktop/Android (anchor download blob) ---------- */
  function triggerDownload(blob, filename) {
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 120000);
  }

  /* ---------- Simpan: iOS (Web Share -> «Save Video/Image») ----------
   * Return: "shared" | "aborted" (user tutup menu) | "gesture"
   * (kedaluwarsa — perlu ketukan lagi) | "failed" */
  async function tryShare(blob, filename, mime) {
    if (!navigator.share) return "failed";
    try {
      const type = (blob.type && blob.type !== "application/octet-stream")
        ? blob.type
        : (mime || "application/octet-stream");
      const file = new File([blob], filename, { type });
      await navigator.share({ files: [file] });
      return "shared";
    } catch (e) {
      const name = e && e.name;
      if (name === "AbortError") return "aborted";
      if (name === "NotAllowedError") return "gesture";
      return "failed";
    }
  }

  /* ---------- Fallback terakhir: buka media di tab ---------- */
  function openFallback(url) {
    toast("Media dibuka di tab baru. Di iPhone: TEKAN-TAHAN video/foto lalu pilih «Save Video» / «Save Photo» agar masuk ke Galeri.", 10000);
    window.open(url, "_blank", "noopener");
  }

  /* ---------- Alur utama ----------
   * saveMedia(url, filename, mime, btn)
   *  - btn: elemen tombol UI (opsional) — dipakai tampil progres. */
  async function saveMedia(url, filename, mime, btn) {
    if (!url) return;
    const useShare = isIOS && typeof navigator !== "undefined" && !!navigator.share;
    const setBtn = (txt) => { if (btn) btn.textContent = txt; };

    // Share sudah 2x gagal -> jangan ulangi; buka langsung + panduan.
    if (useShare && (shareFails.get(url) || 0) >= 2) {
      openFallback(url);
      return;
    }

    // Blob sudah ter-cache (ketukan kedua+).
    if (blobCache.has(url)) {
      if (useShare) {
        // Share dengan gesture BARU — jalur paling andal di iOS.
        const r = await tryShare(blobCache.get(url), filename, mime);
        if (r === "shared") {
          toast("Pilih «Save Video» / «Save Image» di menu share agar tersimpan ke Galeri/Photos.", 7000);
          return;
        }
        if (r === "aborted") return; // user tutup menu — tidak apa-apa
        shareFails.set(url, (shareFails.get(url) || 0) + 1);
        // gesture/failed -> coba fetch ulang di bawah
      } else {
        triggerDownload(blobCache.get(url), filename);
        toast("Media tersimpan. Cek folder Downloads / notifikasi browser.");
        return;
      }
    }

    const prevLabel = btn ? btn.textContent : "";
    if (btn) btn.disabled = true;
    try {
      setBtn("0%");
      const blob = await fetchMedia(url, (p) => {
        if (p >= 0) setBtn(Math.round(p * 100) + "%");
        else setBtn("Mengunduh…");
      });
      blobCache.set(url, blob);

      if (useShare) {
        const r = await tryShare(blob, filename, mime);
        if (r === "shared") {
          toast("Pilih «Save Video» / «Save Image» di menu share agar tersimpan ke Galeri/Photos.", 7000);
          setBtn("⬇ Simpan lagi");
          return;
        }
        if (r === "aborted") {
          toast("Media siap. Ketuk tombol ini sekali lagi untuk memunculkan menu «Save Video» / «Save Image».", 7000);
          setBtn("⬇ Simpan ke Galeri");
          return;
        }
        if (r === "gesture") {
          // Gesture kedaluwarsa karena fetch lama — blob sudah ter-cache,
          // ketukan berikutnya langsung memunculkan menu share.
          toast("Media siap. Ketuk tombol ini sekali lagi untuk memunculkan menu «Save Video» / «Save Image».", 7000);
          setBtn("⬇ Simpan ke Galeri");
          return;
        }
        // failed
        shareFails.set(url, (shareFails.get(url) || 0) + 1);
        openFallback(url);
        setBtn("⬇ Coba lagi");
        return;
      }

      setBtn("Menyimpan…");
      triggerDownload(blob, filename);
      toast("Kalau file tidak muncul di Downloads, ketuk tombol unduh sekali lagi.");
      setBtn("⬇ Simpan lagi");
    } catch (e) {
      console.warn("TG saveMedia gagal:", e);
      openFallback(url);
      setBtn("⬇ Coba lagi");
    } finally {
      if (btn) btn.disabled = false;
      if (btn && btn.textContent === "") btn.textContent = prevLabel || "⬇ Download";
    }
  }

  /* ---------- Nama file aman ---------- */
  function safeName(base, ext) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const raw = base + "_" + stamp + "." + ext;
    return raw.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 120);
  }

  return { isIOS, saveMedia, toast, safeName };
})();