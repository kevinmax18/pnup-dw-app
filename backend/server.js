/**
 * PNUP Data Warehouse API
 * Sistem Penerimaan Mahasiswa Baru - Politeknik Negeri Ujung Pandang
 *
 * Stack: Node.js + Express + MySQL2 (MariaDB) + NodeCache
 * Hosting: Render / Railway (free tier)
 */

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const NodeCache = require("node-cache");
const rateLimit = require("express-rate-limit");

// ─────────────────────────────────────────────
// INISIALISASI
// ─────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3000;
const CACHE_TTL = parseInt(process.env.CACHE_TTL) || 300; // 5 menit

// In-memory cache (TTL per key)
const cache = new NodeCache({ stdTTL: CACHE_TTL, checkperiod: 60 });

// ─────────────────────────────────────────────
// MIDDLEWARE
// ─────────────────────────────────────────────
app.use(cors({ origin: "*" }));
app.use(express.json());

// Rate limiting: 200 request/menit per IP (untuk keadilan saat load test)
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Terlalu banyak request, coba lagi nanti." },
});
app.use("/api/", limiter);

// ─────────────────────────────────────────────
// CONNECTION POOL DATABASE
// ─────────────────────────────────────────────
const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "db_pnup",
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT) || 10,
  queueLimit: 0,
  charset: "utf8mb4",
  // Penting untuk Railway/Render dengan SSL
  ...(process.env.NODE_ENV === "production" && process.env.DB_SSL === "true"
    ? { ssl: { rejectUnauthorized: false } }
    : {}),
});

// Helper: query DB dengan cache
async function queryWithCache(cacheKey, sql, params = []) {
  const hit = cache.get(cacheKey);
  if (hit !== undefined) return { data: hit, cached: true };

  const [rows] = await pool.execute(sql, params);
  cache.set(cacheKey, rows);
  return { data: rows, cached: false };
}

// Helper: response standar
function sendSuccess(res, data, meta = {}) {
  return res.json({ success: true, ...meta, data });
}

function sendError(res, status, message, detail = null) {
  return res.status(status).json({ success: false, message, ...(detail && { detail }) });
}

// ─────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────
app.get("/", (req, res) => {
  res.json({
    name: "PNUP Data Warehouse API",
    version: "1.0.0",
    description: "API untuk Sistem Penerimaan Mahasiswa Baru PNUP",
    endpoints: {
      health: "GET /health",
      calon_mahasiswa: "GET /api/calon-mahasiswa",
      sekolah: "GET /api/sekolah",
      prodi: "GET /api/prodi",
      lokasi: "GET /api/lokasi",
      gender: "GET /api/gender",
      statistik: "GET /api/statistik",
    },
    docs: "Query params tersedia: ?page=1&limit=20&search=keyword",
  });
});

// ─────────────────────────────────────────────
// HEALTH CHECK — WAJIB untuk Render/Railway
// ─────────────────────────────────────────────
app.get("/health", async (req, res) => {
  try {
    await pool.execute("SELECT 1");
    res.json({
      status: "OK",
      database: "connected",
      uptime_seconds: Math.floor(process.uptime()),
      cache_keys: cache.keys().length,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({ status: "ERROR", database: "disconnected", error: err.message });
  }
});

// ─────────────────────────────────────────────
// ENDPOINT 1: DIM_CALON_MAHASISWA
// GET /api/calon-mahasiswa
// Query: ?page=1&limit=20&search=nama&gender=L|P
// ─────────────────────────────────────────────
app.get("/api/calon-mahasiswa", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const search = req.query.search?.trim() || "";
    const gender = req.query.gender?.toUpperCase() || "";

    let whereClauses = [];
    let params = [];

    if (search) {
      whereClauses.push("cm.nama_siswa LIKE ?");
      params.push(`%${search}%`);
    }
    if (gender && ["L", "P"].includes(gender)) {
      whereClauses.push("g.kode_gender = ?");
      params.push(gender);
    }

    const whereSQL = whereClauses.length ? `WHERE ${whereClauses.join(" AND ")}` : "";
    const cacheKey = `calon_mahasiswa_${page}_${limit}_${search}_${gender}`;

    // Hitung total (cache terpisah)
    const countCacheKey = `count_calon_${search}_${gender}`;
    let total;
    const cachedCount = cache.get(countCacheKey);
    if (cachedCount !== undefined) {
      total = cachedCount;
    } else {
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM dim_calon_mahasiswa cm
         JOIN dim_gender g ON cm.id_gender = g.id_gender
         JOIN dim_lokasi l ON cm.id_lokasi = l.id_lokasi
         ${whereSQL}`,
        params
      );
      total = countRows[0].total;
      cache.set(countCacheKey, total);
    }

    const { data, cached } = await queryWithCache(
      cacheKey,
      `SELECT
         cm.id_cm,
         cm.nama_siswa,
         g.kode_gender,
         g.keterangan AS jenis_kelamin,
         l.kabupaten_kota AS domisili
       FROM dim_calon_mahasiswa cm
       JOIN dim_gender g ON cm.id_gender = g.id_gender
       JOIN dim_lokasi l ON cm.id_lokasi = l.id_lokasi
       ${whereSQL}
       ORDER BY cm.id_cm ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    sendSuccess(res, data, {
      meta: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit),
        cached,
      },
    });
  } catch (err) {
    console.error("[calon-mahasiswa]", err.message);
    sendError(res, 500, "Gagal mengambil data calon mahasiswa", err.message);
  }
});

// ─────────────────────────────────────────────
// ENDPOINT 2: DIM_SEKOLAH
// GET /api/sekolah
// Query: ?page=1&limit=20&search=nama_sekolah
// ─────────────────────────────────────────────
app.get("/api/sekolah", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const search = req.query.search?.trim() || "";

    const whereSQL = search ? "WHERE nama_sekolah LIKE ?" : "";
    const params = search ? [`%${search}%`] : [];
    const cacheKey = `sekolah_${page}_${limit}_${search}`;

    const countCacheKey = `count_sekolah_${search}`;
    let total;
    const cachedCount = cache.get(countCacheKey);
    if (cachedCount !== undefined) {
      total = cachedCount;
    } else {
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM dim_sekolah ${whereSQL}`,
        params
      );
      total = countRows[0].total;
      cache.set(countCacheKey, total);
    }

    const { data, cached } = await queryWithCache(
      cacheKey,
      `SELECT id_sekolah, nama_sekolah
       FROM dim_sekolah
       ${whereSQL}
       ORDER BY nama_sekolah ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    sendSuccess(res, data, { meta: { total, page, limit, total_pages: Math.ceil(total / limit), cached } });
  } catch (err) {
    console.error("[sekolah]", err.message);
    sendError(res, 500, "Gagal mengambil data sekolah", err.message);
  }
});

// ─────────────────────────────────────────────
// ENDPOINT 3: DIM_PRODI
// GET /api/prodi
// Query: ?strata=D3|D4&jurusan=id_jurusan
// ─────────────────────────────────────────────
app.get("/api/prodi", async (req, res) => {
  try {
    const strata = req.query.strata?.trim() || "";
    const jurusan = req.query.jurusan ? parseInt(req.query.jurusan) : null;
    const cacheKey = `prodi_${strata}_${jurusan}`;

    let whereClauses = ["p.id_prodi != 999"]; // exclude dummy
    let params = [];

    if (strata) {
      whereClauses.push("TRIM(p.strata) = ?");
      params.push(strata.toUpperCase());
    }
    if (jurusan) {
      whereClauses.push("p.id_jurusan = ?");
      params.push(jurusan);
    }

    const whereSQL = `WHERE ${whereClauses.join(" AND ")}`;

    const { data, cached } = await queryWithCache(
      cacheKey,
      `SELECT
         p.id_prodi,
         TRIM(p.nama_prodi) AS nama_prodi,
         TRIM(p.strata) AS strata,
         j.nama_jurusan
       FROM dim_prodi p
       JOIN dim_jurusan j ON p.id_jurusan = j.id_jurusan
       ${whereSQL}
       ORDER BY j.nama_jurusan ASC, p.nama_prodi ASC`,
      params
    );

    sendSuccess(res, data, { meta: { total: data.length, cached } });
  } catch (err) {
    console.error("[prodi]", err.message);
    sendError(res, 500, "Gagal mengambil data program studi", err.message);
  }
});

// ─────────────────────────────────────────────
// ENDPOINT 4: DIM_LOKASI
// GET /api/lokasi
// Query: ?search=kabupaten&page=1&limit=20
// ─────────────────────────────────────────────
app.get("/api/lokasi", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const search = req.query.search?.trim() || "";
    const cacheKey = `lokasi_${page}_${limit}_${search}`;

    const whereSQL = search ? "WHERE kabupaten_kota LIKE ?" : "";
    const params = search ? [`%${search}%`] : [];

    const countCacheKey = `count_lokasi_${search}`;
    let total;
    const cachedCount = cache.get(countCacheKey);
    if (cachedCount !== undefined) {
      total = cachedCount;
    } else {
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM dim_lokasi ${whereSQL}`,
        params
      );
      total = countRows[0].total;
      cache.set(countCacheKey, total);
    }

    const { data, cached } = await queryWithCache(
      cacheKey,
      `SELECT id_lokasi, kabupaten_kota
       FROM dim_lokasi
       ${whereSQL}
       ORDER BY kabupaten_kota ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    sendSuccess(res, data, { meta: { total, page, limit, total_pages: Math.ceil(total / limit), cached } });
  } catch (err) {
    console.error("[lokasi]", err.message);
    sendError(res, 500, "Gagal mengambil data lokasi", err.message);
  }
});

// ─────────────────────────────────────────────
// ENDPOINT BONUS: DIM_GENDER
// GET /api/gender
// ─────────────────────────────────────────────
app.get("/api/gender", async (req, res) => {
  try {
    const { data, cached } = await queryWithCache(
      "gender_all",
      "SELECT id_gender, kode_gender, keterangan FROM dim_gender ORDER BY id_gender ASC"
    );
    sendSuccess(res, data, { meta: { total: data.length, cached } });
  } catch (err) {
    console.error("[gender]", err.message);
    sendError(res, 500, "Gagal mengambil data gender", err.message);
  }
});

// ─────────────────────────────────────────────
// ENDPOINT BONUS: STATISTIK AGREGAT
// GET /api/statistik
// Berguna untuk dashboard & analisa DW
// ─────────────────────────────────────────────
app.get("/api/statistik", async (req, res) => {
  try {
    const { data, cached } = await queryWithCache(
      "statistik_agregat",
      `SELECT
         (SELECT COUNT(*) FROM dim_calon_mahasiswa WHERE id_gender != 0)   AS total_calon_mahasiswa,
         (SELECT COUNT(*) FROM dim_sekolah)                                 AS total_sekolah,
         (SELECT COUNT(*) FROM dim_prodi WHERE id_prodi != 999)             AS total_prodi,
         (SELECT COUNT(*) FROM dim_lokasi)                                  AS total_lokasi,
         (SELECT COUNT(*) FROM dim_calon_mahasiswa WHERE id_gender = 1)     AS total_laki_laki,
         (SELECT COUNT(*) FROM dim_calon_mahasiswa WHERE id_gender = 2)     AS total_perempuan,
         (SELECT COUNT(*) FROM dim_calon_mahasiswa WHERE id_gender = 3)     AS total_tidak_diketahui`
    );

    const { data: prodiStats, cached: prodiCached } = await queryWithCache(
      "statistik_per_prodi",
      `SELECT
         TRIM(p.nama_prodi)  AS nama_prodi,
         TRIM(p.strata)      AS strata,
         j.nama_jurusan,
         COUNT(fp.id_fact_peminat) AS jumlah_peminat
       FROM dim_prodi p
       JOIN dim_jurusan j ON p.id_jurusan = j.id_jurusan
       LEFT JOIN fact_peminat fp ON p.id_prodi = fp.id_prodi
       WHERE p.id_prodi != 999
       GROUP BY p.id_prodi, p.nama_prodi, p.strata, j.nama_jurusan
       ORDER BY jumlah_peminat DESC`
    );

    sendSuccess(res, { ringkasan: data[0], peminat_per_prodi: prodiStats }, {
      meta: { cached: cached && prodiCached },
    });
  } catch (err) {
    console.error("[statistik]", err.message);
    sendError(res, 500, "Gagal mengambil statistik", err.message);
  }
});

// ─────────────────────────────────────────────
// 404 HANDLER
// ─────────────────────────────────────────────
app.use((req, res) => {
  sendError(res, 404, `Endpoint '${req.method} ${req.path}' tidak ditemukan.`);
});

// ─────────────────────────────────────────────
// ERROR HANDLER GLOBAL
// ─────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("[GLOBAL ERROR]", err);
  sendError(res, 500, "Internal Server Error", err.message);
});

// ─────────────────────────────────────────────
// START SERVER
// Hanya jalan app.listen() jika BUKAN di Vercel
// (Vercel memanggil module export sebagai handler)
// ─────────────────────────────────────────────
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`✅  PNUP DW API berjalan di http://localhost:${PORT}`);
    console.log(`📦  Database : ${process.env.DB_NAME || "db_pnup"} @ ${process.env.DB_HOST || "localhost"}`);
    console.log(`🗄️   Cache TTL : ${CACHE_TTL}s`);
  });
}

module.exports = app;
module.exports = app;