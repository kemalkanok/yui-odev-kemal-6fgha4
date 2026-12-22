# Mimari Tasarım ve Teknik Tercihler

Bu doküman, **Yüksek Hacimli Veri Aktarım ve İşleme Sistemi** projesinde tercih edilen mimari yaklaşımı ve temel teknik kararları özetler.

## 1. Genel Mimari

Sistem, birbirinden ayrılmış (decoupled) 4 ana bileşenden oluşur ve Docker Compose ile orkestre edilir:

```text
[İstemci]
   │  POST /api/imports (CSV)
   ▼
[API Servisi (Express)] ──► [MySQL 8.0 (Prisma ORM)]
   │  BullMQ Job ekler           ▲
   ▼                             │  Toplu Yazma (500'lü batch)
[Redis Kuyruğu] ───────────► [Worker Servisi (BullMQ)]
                                 │
                         [Paylaşımlı Volume: /uploads]
```

* **API ve Worker Ayrımı:** HTTP katmanı (`node_api`) yalnızca dosyayı diske kaydedip veritabanında `Pending` durumunda iş açar ve `202 Accepted` döner. Ağır CSV işleme yükü ayrı bir konteynerde çalışan `node_worker` prosesine devredilir; bu sayede API yanıt süreleri yüksek boyutlu dosyalarda bile etkilenmez.
* **Paylaşımlı Dosya Alanı:** `api` ve `worker` servisleri `./uploads:/usr/src/app/uploads` ortak hacmini (volume) kullanır. Böylece dosya içeriği Redis belleğine yüklenmez, yalnızca dosya yolu kuyruğa iletilir.

## 2. Teknik Tercihler ve Gerekçeleri

| Teknoloji / Yaklaşım | Tercih Nedeni |
| :--- | :--- |
| **Node.js + Express** | Asenkron I/O ve akış (`stream`) tabanlı dosya işleme konusunda yüksek verimlilik ve düşük bellek tüketimi. |
| **BullMQ + Redis** | Kalıcı iş kuyruğu, yeniden deneme (`retry` / `backoff`), eşzamanlılık (`concurrency`) kontrolü ve konteyner yeniden başlatmalarında iş kaybını önleme. |
| **Streaming (`fs.createReadStream` + `csv-parse`)** | Dosyanın tamamını RAM'e almak yerine satır satır okuyarak 1 milyon satır gibi büyük dosyalarda bellek taşmasını (`OOM`) engelleme. |
| **Batch İşleme (`500` satır)** | Her satır için ayrı veritabanı sorgusu atmak yerine `createMany` ile toplu yazma yaparak veritabanı gidiş-dönüş (round-trip) maliyetini düşürme. |
| **Prisma ORM + MySQL 8.0** | Tip güvenli veri modeli, `skipDuplicates` desteği, kolay şema yönetimi ve `@db.Text` gibi alan özelleştirmeleri. |
| **Swagger / OpenAPI (`swagger-ui-express`)** | `/api-docs` üzerinden etkileşimli, güncel ve doğrudan test edilebilir RESTful API dokümantasyonu sunma. |
| **Jest + Supertest** | İş kurallarının (T.C. Kimlik No, e-posta, mükerrerlik) izole **Unit** testleri ve HTTP uçlarının **Integration** testleri ile doğrulanması. |

## 3. Veri Doğrulama ve Hata Yönetimi

* **İki Aşamalı Mükerrerlik Kontrolü:** Hem aynı batch içinde (`Set` ile) hem de veritabanındaki mevcut kayıtlarla (`customerId IN (...)`) çakışmalar tespit edilir.
* **İzlenebilir Hata Raporu:** Geçersiz veya mükerrer satırlar işlemi durdurmak yerine `ImportError` tablosuna satır numarası, hata gerekçesi ve ham veriyle kaydedilir; `/api/imports/:id/errors/csv` üzerinden dışa aktarılabilir.
* **İş Durumu Yaşam Döngüsü:** `Pending` → `Processing` → `Completed` / `Partially_Completed` / `Failed`.
* **Güvenli Hata Kaydı:** Beklenmeyen sistem hatalarında `errorMessage` alanı `@db.Text` olarak tutulur ve olası taşmalara karşı kırpılarak (`slice`) güncellenir.