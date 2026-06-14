# 🎓 PNUP Data Warehouse — Sistem PMB

> **Politeknik Negeri Ujung Pandang**  
> Proyek Application Performance Engineering — Data Warehouse Penerimaan Mahasiswa Baru

---

## 📁 Struktur Folder

```
pnup-dw-app/
│
├── backend/                  ← Node.js + Express API Server
│   ├── server.js             ← Entry point — semua endpoint API didefinisikan di sini
│   ├── package.json          ← Dependensi Node.js (express, mysql2, node-cache, dll)
│   ├── .env.example          ← Template variabel environment (SALIN → .env, jangan di-commit)
│   └── .env                  ← [DIBUAT MANUAL] Kredensial asli — tidak di-commit ke Git
│
├── frontend/
│   └── index.html            ← Dashboard web (pure HTML/CSS/JS, tanpa framework)
│
├── .gitignore                ← Mengecualikan node_modules, .env, log, dll dari Git
├── render.yaml               ← Konfigurasi deployment otomatis ke Render.com
├── railway.toml              ← Konfigurasi deployment otomatis ke Railway.app
└── README.md                 ← Dokumentasi proyek ini
```

---

## 🔌 Endpoint API

| Method | Endpoint               | Dimensi               | Query Params                         |
|--------|------------------------|-----------------------|--------------------------------------|
| GET    | `/health`              | —                     | —                                    |
| GET    | `/api/calon-mahasiswa` | `dim_calon_mahasiswa` | `page`, `limit`, `search`, `gender`  |
| GET    | `/api/sekolah`         | `dim_sekolah`         | `page`, `limit`, `search`            |
| GET    | `/api/prodi`           | `dim_prodi`           | `strata` (D3/D4), `jurusan`          |
| GET    | `/api/lokasi`          | `dim_lokasi`          | `page`, `limit`, `search`            |
| GET    | `/api/gender`          | `dim_gender`          | —                                    |
| GET    | `/api/statistik`       | Semua (agregat)       | —                                    |

---

## ⚙️ Setup Lokal

### 1. Masuk ke folder backend
```bash
cd backend
```

### 2. Salin file environment dan isi kredensial
```bash
cp .env.example .env
```
Buka `.env` lalu isi dengan data koneksi MariaDB Anda:
```
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password_anda
DB_NAME=db_pnup
```

### 3. Install dependensi
```bash
npm install
```

### 4. Jalankan server
```bash
# Mode development (auto-restart saat file berubah)
npm run dev

# Mode production
npm start
```

Server berjalan di: `http://localhost:3000`

### 5. Buka frontend
Buka file `frontend/index.html` langsung di browser, atau gunakan ekstensi Live Server di VS Code.  
Pastikan kolom **URL API** di dashboard diisi `http://localhost:3000`.

---

## 🚀 Deployment ke Render.com (Gratis)

1. Push seluruh folder `pnup-dw-app/` ke repositori GitHub.
2. Masuk ke [render.com](https://render.com) → **New → Blueprint**.
3. Hubungkan repo GitHub Anda — Render akan membaca `render.yaml` otomatis.
4. Di dashboard Render, tambahkan **Environment Variables** untuk service `pnup-dw-api`:
   - `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
5. Klik **Deploy**. URL API akan muncul setelah deploy selesai.
6. Salin URL API tersebut ke kolom URL di halaman `index.html`.

> **Rekomendasi database cloud gratis:** [Aiven for MySQL](https://aiven.io) atau [PlanetScale](https://planetscale.com)

---

## 🚀 Deployment ke Railway.app (Alternatif)

```bash
# Install Railway CLI
npm install -g @railway/cli

# Login
railway login

# Init & deploy dari folder proyek
railway init
railway up
```

Tambahkan variabel environment di Railway Dashboard → **Variables**.

---

## 📊 Langkah Selanjutnya

- **Langkah 2:** Load Testing dengan Apache JMeter (4 endpoint × 3 skenario beban)
- **Langkah 3:** Analisa laporan hasil testing (Throughput, Response Time, Error Rate)
- **Langkah 4:** Optimasi sistem (Indexing DB, API Caching, Connection Pooling)
