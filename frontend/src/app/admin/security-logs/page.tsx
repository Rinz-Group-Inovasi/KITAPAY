'use client';

import React, { useState } from 'react';
import useSWR from 'swr';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import { Listbox, Transition } from '@headlessui/react';
import {
  ShieldWarning,
  MagnifyingGlass,
  CaretDown,
  Check,
  ArrowsClockwise,
  CircleNotch,
  Clock,
  WarningCircle,
} from '@phosphor-icons/react';
import { API_BASE_URL, fetcher } from '@/lib/api';

interface SecurityLogItem {
  id: string;
  created_at: string;
  severity: 'INFO' | 'WARN' | 'HIGH' | 'CRITICAL';
  category: string;
  event: string;
  actor_type: string;
  actor_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  method: string | null;
  path: string | null;
  status_code: number | null;
  details: Record<string, unknown> | null;
}

const SEVERITY_OPTIONS = [
  { id: 'ALL', name: 'Semua Level' },
  { id: 'CRITICAL', name: 'Critical' },
  { id: 'HIGH', name: 'High' },
  { id: 'WARN', name: 'Warn' },
  { id: 'INFO', name: 'Info' },
];

// > Warna Badge Berdasarkan Tingkat Risiko Log Keamanan
function getSeverityBadgeClass(severity: SecurityLogItem['severity']): string {
  if (severity === 'CRITICAL') return 'bg-rose-100 text-rose-800 border-rose-200';
  if (severity === 'HIGH') return 'bg-amber-100 text-amber-800 border-amber-200';
  if (severity === 'WARN') return 'bg-yellow-50 text-yellow-800 border-yellow-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export default function AdminSecurityLogsPage() {
  const [severityFilter, setSeverityFilter] = useState(SEVERITY_OPTIONS[0]);
  const [searchTerm, setSearchTerm] = useState('');

  const queryParams = severityFilter.id === 'ALL' ? '' : `?severity=${severityFilter.id}`;
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    `${API_BASE_URL}/admin/security-logs${queryParams}`,
    fetcher,
    { refreshInterval: 15000 }
  );

  const logs: SecurityLogItem[] = data?.logs || [];
  const tableMissing = Boolean(data?.tableMissing);

  const filteredLogs = logs.filter((item) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      item.event.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.ip_address || '').toLowerCase().includes(q) ||
      (item.path || '').toLowerCase().includes(q) ||
      (item.actor_id || '').toLowerCase().includes(q)
    );
  });

  const criticalCount = logs.filter((l) => l.severity === 'CRITICAL' || l.severity === 'HIGH').length;
  const authFailCount = logs.filter((l) => l.category === 'AUTH_FAILURE' || l.category === 'RATE_LIMIT').length;
  const sessionAnomalyCount = logs.filter((l) => l.category === 'SESSION_ANOMALY').length;

  return (
    <div className="space-y-6">
      {/* > Header & Kontrol Filter Log Keamanan */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <ShieldWarning weight="duotone" className="w-7 h-7 text-rose-600 shrink-0" />
            Log Audit Keamanan
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Catatan real-time percobaan akses ilegal, anomali sesi (IP/device drift), rotasi API key, perubahan webhook, dan aksi admin.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <Listbox value={severityFilter} onChange={setSeverityFilter}>
            <div className="relative w-full sm:w-44 z-20">
              <Listbox.Button className="relative w-full min-h-[44px] cursor-pointer rounded-xl bg-white py-2.5 pl-4 pr-10 text-left shadow-2xs border border-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00DDFD]">
                <span className="block truncate text-sm font-semibold text-slate-800">{severityFilter.name}</span>
                <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5">
                  <CaretDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </span>
              </Listbox.Button>
              <Transition as={React.Fragment} leave="transition ease-in duration-100" leaveFrom="opacity-100" leaveTo="opacity-0">
                <Listbox.Options
                  anchor="bottom start"
                  data-lenis-prevent="true"
                  className="z-[10000] [--anchor-gap:4px] max-h-60 w-(--button-width) overflow-auto overscroll-contain rounded-xl bg-white py-1 text-sm shadow-xl ring-1 ring-black/5 focus:outline-none border border-slate-100"
                >
                  {SEVERITY_OPTIONS.map((opt) => (
                    <Listbox.Option
                      key={opt.id}
                      value={opt}
                      className={({ active }) =>
                        `relative cursor-pointer select-none py-2.5 pl-10 pr-4 ${
                          active ? 'bg-slate-50 text-slate-900' : 'text-slate-700'
                        }`
                      }
                    >
                      {({ selected }) => (
                        <>
                          <span className={`block truncate ${selected ? 'font-bold text-[#00A8C6]' : 'font-medium'}`}>
                            {opt.name}
                          </span>
                          {selected && (
                            <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-[#00A8C6]">
                              <Check className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                        </>
                      )}
                    </Listbox.Option>
                  ))}
                </Listbox.Options>
              </Transition>
            </div>
          </Listbox>

          <div className="flex items-center gap-2 bg-white px-3.5 min-h-[44px] rounded-xl border border-slate-200 shadow-2xs w-full sm:w-64">
            <MagnifyingGlass weight="bold" className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Cari IP, event, endpoint..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-transparent border-none focus:outline-none text-sm font-medium text-slate-900 placeholder:text-slate-400 w-full"
            />
          </div>

          <button
            type="button"
            onClick={() => mutate()}
            disabled={isValidating}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
          >
            <ArrowsClockwise weight="bold" className={`w-4 h-4 ${isValidating ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* > Ringkasan Statistik Cepat */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-500">Total Log Dimuat</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{logs.length}</p>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-rose-700">Critical / High</p>
          <p className="text-2xl font-bold text-rose-700 mt-1">{criticalCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-amber-700">Gagal Auth / Rate Limit</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">{authFailCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <p className="text-xs font-semibold text-slate-600">Anomali Sesi (IP/UA)</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{sessionAnomalyCount}</p>
        </div>
      </div>

      {/* > Peringatan Jika Tabel Belum Dijalankan di Supabase */}
      {tableMissing && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3 text-amber-900">
          <WarningCircle weight="fill" className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">Tabel `security_audit_logs` belum dibuat di Supabase</p>
            <p className="text-amber-800 mt-1">
              Jalankan file <code>supabase/security_audit_logs.sql</code> di Supabase SQL Editor agar seluruh catatan serangan tersimpan permanen di sini.
            </p>
          </div>
        </div>
      )}

      {/* > Daftar Tabel Log Keamanan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {isLoading ? (
          <div className="py-16 text-center text-slate-500 flex items-center justify-center gap-2 text-sm">
            <CircleNotch weight="bold" className="w-5 h-5 animate-spin text-[#00A8C6]" />
            <span>Memuat log keamanan...</span>
          </div>
        ) : error ? (
          <div className="py-16 text-center text-rose-600 text-sm font-medium">
            Gagal memuat log keamanan. Pastikan sesi admin masih aktif lalu coba muat ulang.
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-16 text-center text-slate-500 text-sm">
            Belum ada catatan keamanan yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                  <th className="p-4">Waktu</th>
                  <th className="p-4">Level & Event</th>
                  <th className="p-4">Aktor & IP</th>
                  <th className="p-4">Endpoint</th>
                  <th className="p-4">Detail Forensik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="p-4 align-top whitespace-nowrap text-xs text-slate-500">
                      <div className="flex items-center gap-1.5">
                        <Clock weight="bold" className="w-3.5 h-3.5 text-slate-400" />
                        <span>{format(new Date(log.created_at), 'dd MMM yyyy, HH:mm:ss', { locale: idLocale })}</span>
                      </div>
                    </td>
                    <td className="p-4 align-top">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${getSeverityBadgeClass(
                          log.severity
                        )}`}
                      >
                        {log.severity}
                      </span>
                      <p className="font-bold text-slate-900 mt-1.5 text-xs font-mono">{log.event}</p>
                      <p className="text-[11px] text-slate-500">{log.category}</p>
                    </td>
                    <td className="p-4 align-top text-xs">
                      <p className="font-semibold text-slate-800">
                        {log.actor_type} {log.actor_id ? `(${log.actor_id})` : ''}
                      </p>
                      <p className="font-mono text-slate-600 mt-0.5">IP: {log.ip_address || '-'}</p>
                      {log.user_agent && (
                        <p className="text-[11px] text-slate-400 mt-0.5 max-w-[220px] truncate" title={log.user_agent}>
                          {log.user_agent}
                        </p>
                      )}
                    </td>
                    <td className="p-4 align-top text-xs font-mono">
                      <span className="font-bold text-slate-800">{log.method || '-'}</span>{' '}
                      <span className="text-slate-600 break-all">{log.path || '-'}</span>
                      {log.status_code !== null && (
                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {log.status_code}
                        </span>
                      )}
                    </td>
                    <td className="p-4 align-top text-xs">
                      {log.details && Object.keys(log.details).length > 0 ? (
                        <pre className="bg-slate-50 border border-slate-100 rounded-lg p-2 text-[11px] text-slate-700 font-mono max-w-xs overflow-x-auto whitespace-pre-wrap break-all">
                          {JSON.stringify(log.details, null, 2)}
                        </pre>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

