import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import winston from 'winston';

import paymentRoutes from './routes/payments';
import payoutRoutes from './routes/payouts';
import webhookRoutes from './routes/webhooks';
import adminRoutes from './routes/admin';
import requestRoutes from './routes/requests';
import uploadRoutes from './routes/upload';
import merchantRoutes from './routes/merchant';
import tierRoutes from './routes/tier';
import supportRoutes from './routes/support';
import paymentLinkRoutes from './routes/paymentLinks';
import publicPayRoutes from './routes/publicPay';
import rinzFinanceRoutes from './routes/rinzFinance';
import { runAES256SelfTest } from './utils/aes256';
import { runGlobalLiveSettlement } from './utils/settlement';
import { securityRequestMiddleware } from './utils/securityAudit';
import { activeDefenseMiddleware } from './utils/activeDefense';

dotenv.config();

// Setup Winston Logger
export const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console()
  ],
});

const app = express();
const PORT = process.env.PORT || 4000;

app.use(helmet());

// Universal CORS
app.use(cors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-token', 'x-api-key']
}));

app.use(express.json({
    verify: (req: any, _res, buf) => {
        req.rawBody = buf.toString('utf8');
    }
}));

// > Middleware Active Defense (Honeypot, Auto-Ban Berjenjang, Safe Tarpit — Aman untuk User Real)
app.use(activeDefenseMiddleware);

// > Middleware Audit Keamanan Otomatis (Catat 401/403/429 & Anomali Endpoint API)
app.use(securityRequestMiddleware);

app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', service: 'Kitapay Backend', version: '2.0.2' });
});

// AES-256 Cryptographic Standard Healthcheck & Verification Endpoint
app.get('/api/security/aes-status', (req, res) => {
    const diagnostic = runAES256SelfTest();
    res.status(200).json({
        standard: 'AES-256-GCM',
        cipher: 'aes-256-gcm',
        keyLength: '256-bit (32 bytes)',
        mode: 'Galois/Counter Mode (GCM) Authenticated Encryption',
        authTagLength: '128-bit (16 bytes)',
        ivLength: '96-bit (12 bytes)',
        status: diagnostic.success ? 'ACTIVE_AND_COMPLIANT' : 'DEGRADED',
        compliance: {
            nist: 'NIST SP 800-38D Recommendation for GCM Mode',
            fips: 'FIPS 197 Advanced Encryption Standard (AES)',
            pciDss: 'PCI DSS v4.0 Requirement 3.4 (Strong Cryptography)',
            bankIndonesia: 'PBI Standar Keamanan Sistem Pembayaran & QRIS Dinamis'
        },
        diagnostics: diagnostic.details,
        timestamp: new Date().toISOString()
    });
});

app.use('/api/payments', paymentRoutes);
app.use('/v1/payments', paymentRoutes);
app.use('/api/payouts', payoutRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/merchant', merchantRoutes);
app.use('/api/tier', tierRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/payment-links', paymentLinkRoutes);
app.use('/api/public', publicPayRoutes);
app.use('/api/rinz-finance', rinzFinanceRoutes);

// Centralized Error Handling Middleware
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    logger.error('Unhandled Exception', { 
        message: err.message, 
        stack: err.stack, 
        path: req.path,
        method: req.method,
        ip: req.ip
    });
    
    res.status(500).json({ error: 'Internal Server Error' });
});

app.listen(PORT, () => {
    logger.info(`🚀 Kitapay Backend running on http://localhost:${PORT}`);

    // > Jadwal Settlement H+1 Otomatis Pukul 12.00 WIB Setiap Hari (Termasuk Weekend)
    const runSettlementJob = () => {
        runGlobalLiveSettlement().catch((err) => {
            logger.error('Background settlement failed', { error: err?.message });
        });
    };
    runSettlementJob();
    setInterval(runSettlementJob, 5 * 60 * 1000);
});
