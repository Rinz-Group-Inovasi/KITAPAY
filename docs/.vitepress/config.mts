import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'KitaPay Docs',
  description: 'Dokumentasi Teknis KitaPay, KitaLink & KitaOrder',
  themeConfig: {
    nav: [
      { text: 'Beranda', link: '/' },
      { text: 'Diagram Sistem', link: '/DIAGRAMS' },
      { text: 'ADR', link: '/adr/001-auth-and-tenant-isolation' }
    ],
    sidebar: [
      {
        text: 'Arsitektur & API',
        items: [
          { text: 'Diagram Mermaid', link: '/DIAGRAMS' },
          { text: 'OpenAPI Spec (openapi.yaml)', link: '/openapi.yaml' }
        ]
      },
      {
        text: 'Architecture Decision Records',
        items: [
          { text: 'ADR-001: Auth & Tenant Isolation', link: '/adr/001-auth-and-tenant-isolation' },
          { text: 'ADR-002: Atomic Payout & Fulfillment', link: '/adr/002-atomic-payout-and-fulfillment' },
          { text: 'ADR-003: KitaLink Storefront & UX', link: '/adr/003-kitalink-storefront-and-ux' }
        ]
      }
    ]
  }
});

