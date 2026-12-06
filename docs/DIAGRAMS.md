# Diagram Sistem Ekosistem KitaPay

Dokumen ini memuat diagram visual **Mermaid** untuk seluruh layanan **KitaPay** (Core Payment Gateway, Payouts, KYC & Admin, Webhooks, KitaLink, dan KitaOrder).

---

## 1. Topologi Layanan Ekosistem KitaPay

```mermaid
flowchart LR
    subgraph Users["Pengguna"]
        M["Merchant (/dashboard)"]
        B1["Pembeli API / Snap"]
        B2["Pembeli KitaLink (/[slug])"]
        A["Super Admin (/admin)"]
    end

    FE["Next.js 16 Frontend (Port 3000)"]

    subgraph BE["Express Backend (Port 4000)"]
        AUTH["Auth Middleware (JWT / API Key / Admin HMAC)"]
        PAY["Payments & Snap (/api/payments)"]
        PAYOUT["Payouts & Tier Quota (/api/payouts, /api/tier)"]
        MERCH["Merchant & Lazy Settlement (/api/merchant)"]
        REQ["KYC, Rekening & Profil (/api/requests)"]
        KL["KitaLink & Voucher (/api/payment-links, /api/public)"]
        WH["Webhooks & Forwarding (/api/webhooks)"]
        ADM["Admin & Impersonate (/api/admin)"]
        SEC["AES-256-GCM & Support (/api/security, /api/support)"]
    end

    subgraph Infra["Database & Layanan Pendukung"]
        DB[("Supabase PostgreSQL & OAuth")]
        UP["Upstash Redis (Rate Limit)"]
        PG["Payment Provider (Pakasir / DOKU)"]
        CLD["Cloudinary (Upload KYC & Media)"]
        BOT["KITAPAY MERCHANT BOT (WA / Port 3005)"]
    end

    M --> FE
    B1 --> FE
    B2 --> FE
    A --> FE

    FE -->|"/api/*"| AUTH
    AUTH --> PAY
    AUTH --> PAYOUT
    AUTH --> MERCH
    AUTH --> REQ
    AUTH --> KL
    AUTH --> ADM
    AUTH --> SEC

    PAY --> UP
    PAY --> PG
    PAYOUT --> DB
    MERCH --> DB
    REQ --> CLD
    REQ --> DB
    KL --> DB
    ADM --> DB
    PG -->|"Callback"| WH
    WH --> DB
    WH -->|"Forwarding"| M
    WH -->|"Fulfillment + Invoice"| BOT
    BOT -->|"WhatsApp"| B2
```

---

## 2. Alur Pembayaran QRIS API/Snap, Webhook & Settlement

```mermaid
sequenceDiagram
    actor Merchant as Sistem Merchant
    actor Buyer as Pembeli
    participant API as Backend (/api/payments)
    participant PG as Pakasir / DOKU
    participant WH as Webhook (/api/webhooks)
    participant DB as Supabase DB

    Merchant->>API: POST /api/payments/create (x-api-key / Bearer sk_live_)
    API->>PG: Generate Dynamic QRIS
    PG-->>API: qrisString, externalId, expiresAt
    API->>DB: Insert transactions (PENDING, net_amount, base_fee, kitapay_fee)
    API-->>Merchant: qrisString & transactionId

    Buyer->>PG: Scan & Bayar QRIS
    PG->>WH: POST /api/webhooks/kitapay atau /doku (signed)
    WH->>WH: Verify Signature (+ authoritative check DOKU)
    WH->>DB: Update status = PAID & tambah pending_balance
    WH-->>Merchant: Forward webhook ke webhook_url (jika diset)
    WH->>DB: Insert webhook_logs

    Note over Merchant,DB: Lazy Settlement (Senin-Jumat WIB, H+1 Live / 1 menit Sandbox)
    Merchant->>DB: Buka Dashboard (/api/merchant/dashboard/:id)
    DB-->>Merchant: Pindahkan pending_balance -> available_balance (settled = true)
```

---

## 3. Alur KitaLink & Auto-Delivery KitaOrder (WhatsApp)

```mermaid
sequenceDiagram
    actor Buyer as Pembeli
    participant FE as Storefront (/[slug]/cart)
    participant PUB as Backend (/api/public)
    participant WH as Webhook (/api/webhooks)
    participant WA as KitaOrder Bot (3005)

    Buyer->>FE: Pilih produk, isi Nama Pembeli, optional Voucher
    FE->>PUB: POST /api/public/store/:storeSlug/validate-voucher
    PUB-->>FE: Diskon & finalSubtotal
    FE->>PUB: POST /api/public/store/:storeSlug/checkout
    PUB-->>FE: QRIS + Countdown

    Buyer->>WH: Pembayaran QRIS Lunas (PAID)
    WH->>WA: fulfillPaymentLinkOrder(tx)
    Note over WA: Kurangi stock, pop digital_stock_items (per_unit_delivery), increment voucher used_count, simpan metadata.deliveries
    WA-->>Buyer: Kirim Invoice + Konten Digital via WhatsApp
    FE->>PUB: Polling GET /api/public/store/:storeSlug/delivery
    PUB-->>FE: paid: true + deliveries
```

---

## 4. Alur KYC, Rekening Bank & Penarikan Dana (Payout)

```mermaid
sequenceDiagram
    actor Merchant as Merchant
    participant REQ as Backend (/api/requests)
    participant ADM as Admin (/api/admin)
    participant PAYOUT as Backend (/api/payouts)
    participant DB as Supabase DB

    Merchant->>REQ: POST /api/requests/submit (KYC / BANK_ACCOUNT_ADD / PROFILE_EDIT)
    Note over REQ: KYC dapat auto-verified oleh KycEngine OCR atau masuk PENDING
    ADM->>DB: GET /api/admin/requests & Approve (requireAdmin)
    DB-->>Merchant: verification_status = VERIFIED

    Merchant->>PAYOUT: POST /api/payouts/request (Bearer JWT / API Key)
    Note over PAYOUT: Cek hari/jam kerja WIB (Senin-Jumat 09.00-20.00), kuota gratis Jago/Tier
    PAYOUT->>DB: Optimistic Lock Update saldo (WHERE balance = old AND >= amount)
    PAYOUT->>DB: Insert merchant_requests (WITHDRAWAL, PENDING)
    PAYOUT-->>Merchant: Penarikan berhasil diajukan
```

---

## 5. Entity Relationship Diagram (Seluruh Database KitaPay)

```mermaid
erDiagram
    merchants ||--o{ transactions : "receives"
    merchants ||--o{ payouts : "withdraws"
    merchants ||--o{ merchant_requests : "submits"
    merchants ||--o{ webhook_logs : "logs"
    merchants ||--o{ payment_links : "owns"
    merchants ||--o{ kitalink_vouchers : "creates"

    merchants {
        uuid id PK
        varchar email UK
        varchar business_name
        varchar verification_status
        decimal available_balance
        decimal pending_balance
        decimal sandbox_balance
        boolean charge_fee_to_customer
        varchar webhook_url
        boolean show_social_proof
        boolean hide_watermark
        jsonb store_socials
    }

    transactions {
        uuid id PK
        uuid merchant_id FK
        varchar external_id UK
        decimal amount
        decimal base_fee
        decimal kitapay_fee
        decimal net_amount
        varchar status
        boolean is_sandbox
        boolean settled
        jsonb metadata
    }

    payouts {
        uuid id PK
        uuid merchant_id FK
        decimal amount
        decimal fee
        decimal net_payout
        varchar payout_type
        varchar status
        varchar bank_code
        varchar account_number
    }

    merchant_requests {
        uuid id PK
        uuid merchant_id FK
        varchar request_type
        jsonb payload
        varchar status
    }

    webhook_logs {
        uuid id PK
        uuid merchant_id FK
        varchar event_type
        jsonb payload
        int response_status
    }

    payment_links {
        uuid id PK
        uuid merchant_id FK
        text slug UK
        bigint price
        bigint original_price
        integer stock
        boolean per_unit_delivery
        jsonb digital_stock_items
        boolean flash_sale_enabled
        bigint flash_sale_price
        timestamptz flash_sale_end
        integer max_qty_per_checkout
    }

    kitalink_vouchers {
        uuid id PK
        uuid merchant_id FK
        text code
        text discount_type
        bigint discount_value
        integer max_uses
        integer used_count
        timestamptz expires_at
        boolean is_active
    }

    admin_users {
        uuid id PK
        varchar email UK
        varchar password_hash
    }
```
