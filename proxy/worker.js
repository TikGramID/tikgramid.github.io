/**
 * TikGram ID — Proxy Media Cadangan (Cloudflare Worker)
 * ---------------------------------------------------------------------
 * STATUS: OPSIONAL. Terverifikasi Des 2026, CDN Instagram dan TikTok
 * sudah mengirim "Access-Control-Allow-Origin: *", jadi situs bisa fetch
 * media langsung tanpa backend. Worker ini hanya cadangan bila someday
 * CDN mengubah policy CORS-nya (fetch langsung diblokir browser).
 *
 * Worker ini meneruskan request media + menempelkan header CORS, jadi
 * situs bisa mengambil file sebagai Blob dan menyimpannya ke Galeri.
 *
 * Deploy: lihat DEPLOY.md di folder ini (via dashboard, gratis).
 * Batas free plan: 100.000 request/hari.
 */

const ALLOWED_HOST_SUFFIXES = [
  // Instagram / Meta CDN
  "cdninstagram.com",
  "fbcdn.net",
  "lookaside.instagram.com",
  "instagram.com",
  // TikTok / ByteDance CDN
  "tiktok.com",
  "tiktokv.com",
  "tiktokcdn.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-us.com",
  "ibytedap.com",
  "byteoversea.com",
  "byteover.com",
  "byteimg.com",
  "pstatp.com",
  "snssdk.com",
  "ttwstatic.com",
  "douyin.com",
  "douyinstatic.com",
  "douyinpic.com",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function hostAllowed(hostname) {
  return ALLOWED_HOST_SUFFIXES.some(
    (s) => hostname === s || hostname.endsWith("." + s)
  );
}

export default {
  async fetch(request) {
    // Pre-flight CORS (mis. bila suatu saat ada request non-simple).
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonError(405, "Method not allowed");
    }

    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get("url");
    if (!target || !/^https?:\/\//i.test(target)) {
      return jsonError(400, "Parameter ?url= wajib diisi dengan URL http(s)");
    }

    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return jsonError(400, "URL tidak valid");
    }

    // Anti open-proxy: hanya host media IG/TikTok yang diizinkan.
    if (!hostAllowed(parsed.hostname)) {
      return jsonError(403, "Host tidak diizinkan: " + parsed.hostname);
    }

    let upstream;
    try {
      upstream = await fetch(parsed.toString(), {
        method: request.method,
        headers: {
          // iOS Safari UA — beberapa media CDN menolak UA server/robot.
          "User-Agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) " +
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
          Accept: "*/*",
          // Referer sengaja tidak dikirim (sebagian CDN menolak Referer asing).
        },
        cf: { cacheTtl: 600 },
      });
    } catch (e) {
      return jsonError(
        502,
        "Gagal menghubungi server media: " + (e && e.message ? e.message : String(e))
      );
    }

    const headers = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    headers.set("Cache-Control", "public, max-age=600");
    // Header berikut kadang mengganggu pemutaran/unduh — buang saja.
    headers.delete("Content-Security-Policy");
    headers.delete("X-Frame-Options");

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  },
};