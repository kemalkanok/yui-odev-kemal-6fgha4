# Yüksek Hacimli Veri Aktarım ve İşleme Sistemi (Node.js + MySQL + Prisma + BullMQ/Redis + Docker)

YUI Teknoloji teknik ödevi kapsamında geliştirilen; CSV dosyalarıyla gelen müşteri kayıtlarını akış (`stream`) tabanlı okuyup doğrulayan, merkezi MySQL veritabanına toplu aktaran, hatalı/mükerrer kayıtları raporlayan ve işlemleri **Redis + BullMQ** tabanlı bağımsız worker mimarisiyle arka planda yürüten backend projesidir.

---

## İçindekiler

1. [Mimari Genel Bakış](#mimari-genel-bak%C4%B1%C5%9F)
2. [Proje Yapısı](#proje-yap%C4%B1s%C4%B1)
3. [Ön Gereksinimler](#%C3%B6n-gereksinimler)
4. [Kurulum ve Çalıştırma (Docker)](#kurulum-ve-%C3%A7al%C4%B1%C5%9Ft%C4%B1rma-docker)
5. [RESTful API Dokümantasyonu](#restful-api-dok%C3%BCmantasyonu)
6. [Unit ve Integration Testler](#unit-ve-integration-testler)
7. [Sık Karşılaşılan Sorunlar](#s%C4%B1k-kar%C5%9F%C4%B1la%C5%9F%C4%B1lan-sorunlar)

---

## Mimari Genel Bakış

* **API (`src/app.js`):** Express tabanlı REST API, dosya yükleme ve `/api-docs` üzerinde canlı Swagger UI dokümantasyonu.
* **Kuyruk & Worker (`src/queues/import.queue.js`, `src/workers/import.worker.js`):** Redis üzerinde BullMQ kuyruğu ve ayrı konteynerde çalışan bağımsız arka plan işçisi.
* **İşleme Servisi (`src/services/import.processor.js`):** `fs.createReadStream` + `csv-parse` ile 500 satırlık partiler halinde bellek dostu okuma, T.C. Kimlik No algoritması, e-posta/tarih/zorunlu alan kontrolleri ve mükerrer `Customer ID` tespiti.
* **Veritabanı (`prisma/schema.prisma`):** MySQL 8.0 üzerinde Prisma ORM (`Customer`, `ImportJob`, `ImportError`, `User`).
* **Paylaşımlı Hacim:** `api` ve `worker` servisleri `./uploads:/usr/src/app/uploads` üzerinden aynı dosya sistemini paylaşır.

---

## Proje Yapısı

```text
node-mysql-docker/
├── prisma/
│   └── schema.prisma
├── src/
│   ├── config/
│   │   ├── prisma.js
│   │   ├── redis.js
│   │   └── swagger.js
│   ├── controllers/
│   │   ├── csv.controller.js
│   │   ├── import.controller.js
│   │   ├── upload.controller.js
│   │   └── user.controller.js
│   ├── queues/
│   │   └── import.queue.js
│   ├── routes/
│   │   ├── csv.routes.js
│   │   ├── import.routes.js
│   │   ├── upload.routes.js
│   │   └── user.routes.js
│   ├── services/
│   │   └── import.processor.js
│   ├── workers/
│   │   └── import.worker.js
│   └── app.js
├── tests/
│   ├── unit/
│   │   └── import.processor.test.js
│   └── integration/
│       └── import.api.test.js
├── uploads/
├── .dockerignore
├── .env
├── Dockerfile
├── docker-compose.yml
├── musteri_aktarim_10000.csv
├── package.json
└── README.md
```

---

## Ön Gereksinimler

* Docker ve Docker Compose (`docker compose version`)
* Yerel test/CLI çalıştırmak için Node.js 20+ ve npm

---

## Kurulum ve Çalıştırma (Docker)

1. **Ortam değişkenlerini hazırlayın (`.env`):**

   ```env
   PORT=3000
   MYSQL_ROOT_PASSWORD=rootpassword
   MYSQL_DATABASE=mydb
   MYSQL_USER=user
   MYSQL_PASSWORD=password
   
   DATABASE_URL="mysql://user:password@db:3306/mydb"
   
   REDIS_HOST=redis
   REDIS_PORT=6379
   WORKER_CONCURRENCY=3
   ```

2. **Servisleri derleyin ve ayağa kaldırın:**

   ```bash
   docker compose up -d --build
   ```

   *(Host makinede 3306 portu doluysa `docker-compose.yml` içinde `db` port eşlemesini `"3307:3306"` olarak kullanın; konteyner içi bağlantı `db:3306` olarak devam eder.)*

3. **Prisma şemasını MySQL'e uygulayın ve Client üretin:**

   ```bash
   docker compose exec api npx prisma db push
   docker compose exec api npx prisma generate
   ```

4. **Konteyner durumlarını ve worker loglarını doğrulayın:**

   ```bash
   docker compose ps
   docker compose logs -f worker
   ```

---

## RESTful API Dokümantasyonu

* **Base URL:** `http://localhost:3000`
* **Swagger UI:** `http://localhost:3000/api-docs`
* **OpenAPI JSON:** `http://localhost:3000/api-docs.json`

### 1. Müşteri CSV Aktarım & Raporlama (`/api/imports`)

| Method | Path | Açıklama | Başarı Kodu |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/imports` | CSV yükler ve BullMQ kuyruğuna ekler | `202 Accepted` |
| `GET` | `/api/imports` | Geçmiş ve aktif işlemleri sayfalı listeler | `200 OK` |
| `GET` | `/api/imports/:id` | İşlem durumu, sayaçlar ve ilerleme yüzdesini döner | `200 OK` |
| `GET` | `/api/imports/:id/errors` | Hatalı/mükerrer satırları sayfalı listeler | `200 OK` |
| `GET` | `/api/imports/:id/errors/csv` | Hata raporunu `.csv` dosyası olarak indirir | `200 OK` |

#### `POST /api/imports` — CSV Yükleme

* **Request (`multipart/form-data`):** `file` alanı (`.csv`, max `200 MB`).
* **Beklenen kolonlar:** `Customer ID`, `First Name`, `Last Name`, `National ID`, `Email`, `Phone`, `Birth Date`, `Created Date`.

```bash
curl -X POST http://localhost:3000/api/imports \
  -F "file=@./musteri_aktarim_10000.csv"
```

**Örnek Yanıt (`202 Accepted`):**

```json
{
  "message": "CSV dosyası kuyruğa alındı.",
  "jobId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "Pending",
  "uploadedAt": "2026-12-14T13:27:00.000Z"
}
```

#### `GET /api/imports` — İşlem Geçmişi

```bash
curl "http://localhost:3000/api/imports?page=1&limit=10"
```

#### `GET /api/imports/:id` — İşlem Durumu ve İlerleme

Desteklenen durumlar: `Pending`, `Processing`, `Completed`, `Partially_Completed`, `Failed`.

```bash
curl http://localhost:3000/api/imports/<JOB_ID>
```

#### `GET /api/imports/:id/errors` — Hatalı Kayıtlar

```bash
curl "http://localhost:3000/api/imports/<JOB_ID>/errors?page=1&limit=20"
```

#### `GET /api/imports/:id/errors/csv` — CSV Hata Raporu İndir

```bash
curl -O -J "http://localhost:3000/api/imports/<JOB_ID>/errors/csv"
```

### 2. Kullanıcı ve Genel Dosya Yükleme Uçları

* `GET /` — Health check (`API is running...`)
* `POST /api/users` — Kullanıcı oluştur (`{ "email", "name" }`)
* `GET /api/users` — Kullanıcıları listele
* `GET /api/users/:id` — ID ile kullanıcı getir
* `POST /api/upload` — Genel dosya yükleme (`multipart/form-data`, `file`, max `5 MB`, JPEG/PNG/WebP/PDF)

---

## Unit ve Integration Testler

Jest ve Supertest ile doğrulama algoritmalarını (Unit) ve HTTP API uçlarını (Integration) test edebilirsiniz:

```bash
npm install
npm test
```

Ayrı ayrı çalıştırmak için:

```bash
npm run test:unit
npm run test:integration
```

---

## Sık Karşılaşılan Sorunlar

* **Bind for 0.0.0.0:3306 failed:** Host port çakışmasıdır; `docker-compose.yml` içinde `3307:3306` kullanın veya yerel MySQL servisini durdurun.
* **Container `mysql_db` unhealthy:** `.env` şifrelerini kontrol edin; şifre değiştiyse eski veriyi silmeyi kabul ederek `docker compose down -v` ile volume'u sıfırlayın.
* **Canlı kod değişiklikleri algılanmıyor:** `package.json` içinde `nodemon -L` kullandığınızdan ve `volumes` altında `.:/usr/src/app` eşlemesinin aktif olduğundan emin olun.
* **`errorMessage` kolon taşması:** `prisma/schema.prisma` içinde `ImportJob.errorMessage` alanının `@db.Text` olduğundan emin olup `npx prisma db push` çalıştırın.