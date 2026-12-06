-- Supabase Schema for Kitapay

-- 1. Merchants Table
CREATE TABLE IF NOT EXISTS merchants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    business_name VARCHAR(255) NOT NULL,
    whatsapp_number VARCHAR(50),
    verification_status VARCHAR(50) DEFAULT 'PENDING', -- PENDING, VERIFIED
    available_balance DECIMAL(15, 2) DEFAULT 0.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Transactions Table
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID REFERENCES merchants(id) ON DELETE CASCADE,
    external_id VARCHAR(255) UNIQUE, -- ID from Pakasir
    amount DECIMAL(15, 2) NOT NULL,
    base_fee DECIMAL(15, 2) NOT NULL, -- Pakasir Fee
    kitapay_fee DECIMAL(15, 2) NOT NULL, -- Kitapay Margin Fee
    total_deduction DECIMAL(15, 2) NOT NULL, -- Base + Kitapay Fee
    net_amount DECIMAL(15, 2) NOT NULL, -- Amount - Total Deduction
    payment_method VARCHAR(100) DEFAULT 'QRIS',
    qris_string TEXT,
    status VARCHAR(50) DEFAULT 'PENDING', -- PENDING, PAID, EXPIRED, FAILED
    customer_email VARCHAR(255),
    customer_whatsapp VARCHAR(50),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Payouts Table
CREATE TABLE IF NOT EXISTS payouts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID REFERENCES merchants(id) ON DELETE CASCADE,
    external_payout_id VARCHAR(255), -- ID from Pakasir
    amount DECIMAL(15, 2) NOT NULL,
    fee DECIMAL(15, 2) NOT NULL,
    net_payout DECIMAL(15, 2) NOT NULL,
    payout_type VARCHAR(50) NOT NULL, -- SCHEDULED_FREE, INSTANT_PAID
    status VARCHAR(50) DEFAULT 'PENDING', -- PENDING, PROCESSING, COMPLETED, FAILED
    bank_code VARCHAR(100),
    account_number VARCHAR(100),
    account_name VARCHAR(255),
    scheduled_for TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_transactions_merchant_id ON transactions(merchant_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_external_id ON transactions(external_id);
CREATE INDEX IF NOT EXISTS idx_payouts_merchant_id ON payouts(merchant_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);

-- 4. Admin Users Table
CREATE TABLE IF NOT EXISTS admin_users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Default admin should be claimed via the application setup flow

-- 5. Merchant Requests Table (KYC & Profile Edits)
CREATE TABLE IF NOT EXISTS merchant_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID REFERENCES merchants(id) ON DELETE CASCADE,
    request_type VARCHAR(50) NOT NULL, -- 'KYC' or 'PROFILE_EDIT'
    payload JSONB NOT NULL, -- stores cloudinary URLs or new profile data
    status VARCHAR(50) DEFAULT 'PENDING', -- 'PENDING', 'APPROVED', 'REJECTED'
    notes TEXT, -- optional rejection reason
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_merchant_requests_merchant_id ON merchant_requests(merchant_id);
CREATE INDEX IF NOT EXISTS idx_merchant_requests_status ON merchant_requests(status);

-- Add webhook_url to merchants
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS webhook_url VARCHAR(255);

-- 6. Webhook Logs Table
CREATE TABLE IF NOT EXISTS webhook_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID REFERENCES merchants(id) ON DELETE CASCADE,
    event_type VARCHAR(50) NOT NULL,
    payload JSONB NOT NULL,
    response_status INT,
    response_body TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhook_logs_merchant_id ON webhook_logs(merchant_id);

-- Instant Payment Links (Zero-Code Onboarding)
CREATE TABLE IF NOT EXISTS public.payment_links (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    description text DEFAULT '',
    price bigint NOT NULL CHECK (price >= 1000),
    charge_fee_to_customer boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_links_merchant_id ON public.payment_links(merchant_id);
CREATE INDEX IF NOT EXISTS idx_payment_links_slug ON public.payment_links(slug);

-- Storefront Bio-Link & Digital Delivery Columns
ALTER TABLE public.merchants
    ADD COLUMN IF NOT EXISTS store_banner_url text,
    ADD COLUMN IF NOT EXISTS store_avatar_url text,
    ADD COLUMN IF NOT EXISTS store_bio text DEFAULT '',
    ADD COLUMN IF NOT EXISTS store_theme text DEFAULT 'light',
    ADD COLUMN IF NOT EXISTS store_socials jsonb DEFAULT '{}'::jsonb;

ALTER TABLE public.payment_links
    ADD COLUMN IF NOT EXISTS thumbnail_url text,
    ADD COLUMN IF NOT EXISTS digital_content text DEFAULT '';

-- Transaction Metadata (Product items, source KitaOrder / Payment Link, buyer notes)
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}'::jsonb;

-- Stock, Discount, and Per-Unit Unique Digital Delivery Columns
ALTER TABLE public.payment_links
    ADD COLUMN IF NOT EXISTS stock integer,
    ADD COLUMN IF NOT EXISTS original_price bigint,
    ADD COLUMN IF NOT EXISTS per_unit_delivery boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS digital_stock_items jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 11. Flash Sale, Social Proof, Watermark Control & Vouchers (KitaLink)
ALTER TABLE public.payment_links
    ADD COLUMN IF NOT EXISTS flash_sale_enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS flash_sale_price bigint,
    ADD COLUMN IF NOT EXISTS flash_sale_start timestamptz,
    ADD COLUMN IF NOT EXISTS flash_sale_end timestamptz,
    ADD COLUMN IF NOT EXISTS max_qty_per_checkout integer;

ALTER TABLE public.merchants
    ADD COLUMN IF NOT EXISTS show_social_proof boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hide_watermark boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.kitalink_vouchers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    code text NOT NULL,
    discount_type text NOT NULL CHECK (discount_type IN ('PERCENT', 'FIXED')),
    discount_value bigint NOT NULL,
    max_uses integer,
    used_count integer NOT NULL DEFAULT 0,
    expires_at timestamptz,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (merchant_id, code)
);
