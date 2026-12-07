import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';

interface DispatchRecord {
  id: string;
  no: number;
  dispatchStatus: string;
  requestDate: string;
  loadingDate: string;
  loadingTime: string;
  unloadingDate: string;
  unloadingTime: string;
  requester: string;
  contact: string;
  itemCategory: string;
  itemName: string;
  pltCount: number;
  jigSpec: string;
  jigQty: number;
  totalWeightKg: number;
  origin: string;
  originAddress: string;
  originManager: string;
  originPhone: string;
  waypoints: string;
  waypointsAddress: string;
  waypointsPhone: string;
  waypointsManager: string;
  destination: string;
  destinationAddress: string;
  destinationPhone: string;
  destinationManager: string;
  requestedTonnage: string;
  requestedBodyType: string;
  vehicleCount: number;
  confirmedTonnage: string;
  loadingMethod: string;
  isUrgentException: boolean;
  urgentApprover: string;
  notes: string;
}

const INITIAL_DISPATCHES: DispatchRecord[] = [
  {
    id: 'disp-1',
    no: 1,
    requestDate: '2026-11-26',
    loadingDate: '2026-11-27',
    loadingTime: '오전 09시',
    unloadingDate: '2026-11-27',
    unloadingTime: '오후 02시',
    requester: '이찬호 매니저',
    contact: '',
    itemCategory: '혼적',
    itemName: 'NQ6e RECL 부품, 리벳팅 지그',
    pltCount: 2,
    jigSpec: '1800×1200×1500',
    jigQty: 1,
    totalWeightKg: 1050,
    origin: '다올이엔지',
    originAddress: '',
    originManager: '',
    originPhone: '',
    waypoints: '탑런몰드텍, 아자텍',
    waypointsAddress: '',
    waypointsPhone: '',
    waypointsManager: '',
    destination: 'NKS',
    destinationAddress: '',
    destinationPhone: '',
    destinationManager: '',
    requestedTonnage: '5톤',
    requestedBodyType: '윙바디',
    vehicleCount: 1,
    confirmedTonnage: '3.5톤 윙',
    loadingMethod: '지게차',
    isUrgentException: false,
    urgentApprover: '',
    dispatchStatus: '',
    notes: '실적재량 검증 후 5톤→3.5톤 하향 조정',
  },
  {
    id: 'disp-2',
    no: 2,
    requestDate: '2026-11-26',
    loadingDate: '2026-11-28',
    loadingTime: '오전 10시',
    unloadingDate: '2026-11-28',
    unloadingTime: '오후 03시',
    requester: '김민수 책임',
    contact: '',
    itemCategory: '부품',
    itemName: 'NQ6e 시트프레임 시작품',
    pltCount: 2,
    jigSpec: '-',
    jigQty: 0,
    totalWeightKg: 380,
    origin: '다올이엔지',
    originAddress: '',
    originManager: '',
    originPhone: '',
    waypoints: '-',
    waypointsAddress: '',
    waypointsPhone: '',
    waypointsManager: '',
    destination: 'NKS',
    destinationAddress: '',
    destinationPhone: '',
    destinationManager: '',
    requestedTonnage: '1톤',
    requestedBodyType: '카고',
    vehicleCount: 1,
    confirmedTonnage: '합차(NO.1)',
    loadingMethod: '지게차',
    isUrgentException: false,
    urgentApprover: '',
    dispatchStatus: '',
    notes: '11/27 NO.1 차량과 출발·도착지 동일 → 일정 조율 합차',
  },
  {
    id: 'disp-3',
    no: 3,
    requestDate: '2026-11-26',
    loadingDate: '2026-11-27',
    loadingTime: '오후 01시',
    unloadingDate: '2026-11-27',
    unloadingTime: '오후 04시',
    requester: '박준영 매니저',
    contact: '',
    itemCategory: '부품',
    itemName: '전동 리클라이너 샘플 박스',
    pltCount: 2,
    jigSpec: '-',
    jigQty: 0,
    totalWeightKg: 420,
    origin: '가장공장',
    originAddress: '',
    originManager: '',
    originPhone: '',
    waypoints: '-',
    waypointsAddress: '',
    waypointsPhone: '',
    waypointsManager: '',
    destination: '탑런몰드텍',
    destinationAddress: '',
    destinationPhone: '',
    destinationManager: '',
    requestedTonnage: '2.5톤',
    requestedBodyType: '카고',
    vehicleCount: 1,
    confirmedTonnage: '1톤 카고',
    loadingMethod: '지게차',
    isUrgentException: false,
    urgentApprover: '',
    dispatchStatus: '',
    notes: '1100각 2PLT(420kg) → 1톤 적재 기준 적용',
  },
  {
    id: 'disp-4',
    no: 4,
    requestDate: '2026-11-27',
    loadingDate: '2026-11-30',
    loadingTime: '오전 09시',
    unloadingDate: '2026-11-30',
    unloadingTime: '오후 01시',
    requester: '최지훈 선임',
    contact: '',
    itemCategory: '용접지그',
    itemName: 'FRT BACK 용접지그 메인프레임',
    pltCount: 0,
    jigSpec: '3200×1650×1800',
    jigQty: 1,
    totalWeightKg: 1950,
    origin: '가장공장',
    originAddress: '',
    originManager: '',
    originPhone: '',
    waypoints: '-',
    waypointsAddress: '',
    waypointsPhone: '',
    waypointsManager: '',
    destination: '아자텍',
    destinationAddress: '',
    destinationPhone: '',
    destinationManager: '',
    requestedTonnage: '5톤',
    requestedBodyType: '카고',
    vehicleCount: 1,
    confirmedTonnage: '3.5톤 카고',
    loadingMethod: '크레인',
    isUrgentException: false,
    urgentApprover: '',
    dispatchStatus: '',
    notes: '단독 지그 1대(폭 1.65m, 1.95톤) → 3.5톤 적정',
  },
  {
    id: 'disp-5',
    no: 5,
    requestDate: '2026-11-27',
    loadingDate: '2026-11-30',
    loadingTime: '오전 10시',
    unloadingDate: '2026-11-30',
    unloadingTime: '오후 02시',
    requester: '이찬호 매니저',
    contact: '',
    itemCategory: '부품',
    itemName: '스페어파츠 및 센서류 일체',
    pltCount: 3,
    jigSpec: '-',
    jigQty: 0,
    totalWeightKg: 650,
    origin: '가장공장',
    originAddress: '',
    originManager: '',
    originPhone: '',
    waypoints: '-',
    waypointsAddress: '',
    waypointsPhone: '',
    waypointsManager: '',
    destination: '아자텍',
    destinationAddress: '',
    destinationPhone: '',
    destinationManager: '',
    requestedTonnage: '2.5톤',
    requestedBodyType: '윙바디',
    vehicleCount: 1,
    confirmedTonnage: '합차(NO.4)',
    loadingMethod: '지게차',
    isUrgentException: false,
    urgentApprover: '',
    dispatchStatus: '',
    notes: '동일 일자·동일 노선 → 5톤 윙 혼적 전환 검토',
  },
];

const DEFAULT_CATEGORIES = ['부품', '용접지그', '용접부스', '조립설비', '기타'];
const DEFAULT_TONNAGES = ['1톤', '2.5톤', '3.5톤', '5톤', '5톤 장축', '11톤'];
const DEFAULT_BODY_TYPES = ['윙바디', '카고'];
const DEFAULT_NOTES_LABEL = '비고 (절감사유 / 특이사항)';
const DEFAULT_ITEM_NAME_LABEL = '사용내역 (품명)';

const DEFAULT_REQUESTERS = [
  '김용범책임',
  '박수철책임',
  '이재준책임',
  '한재철책임',
  '이찬호매니저',
  '지승환매니저',
  '이만수책임',
  '신진호매니저',
  '박한샘책임',
  '오지운매니저',
];

const DEFAULT_SITE_MANAGERS = [
  '김용범책임 / 010-9334-0807',
  '박수철책임 / 010-3504-7279',
  '이재준책임 / 010-5098-1632',
  '한재철책임 / 010-8349-5006',
  '이찬호 / 010-5160-5033',
  '지승환 / 010-4196-6231',
  '이만수책임/ 010-9961-2435',
  '신진호매니저 / 010-9985-2189',
  '박한샘책임 / 010-4991-2228',
  '오지운매니저 / 010-3084-7851',
  '여상활이사(웰픽스) / 010-5005-7343',
  '양승화 매니저 010-4947-4853',
  '박장근과장(강산)/  010-7739-1530',
  '정철 대표 / 010-6515-7258',
  '이경민과장(누리) / 010-9353-7699',
  '김홍기책임(NKS) / 010-7120-0573',
  '이대진과장(미래테크) / 010 2679 8238',
  '김나휘사원(지성솔루션) / 010-8382-0399',
  '조현아과장(삼진포장) / 010-2207-4613',
  '김영우차장(아자텍) / 010-2313-2392',
  '백승우차장(웰픽스) / 010-8728-5225',
  '이상민주임(MDI) / 010-5822-8191',
  '김주동부사장(우림테크) / 010-2885-0535',
  '강병화소장(삼진포장) / 010-8875-4094',
];

const DEFAULT_LOCATIONS = [
  '다올ENG / 경기도 오산시 가장산업서북로 75',
  '디에스시동탄 / 동탄산단10길 6',
  '현대트랜시스 / 경기 화성시 동탄대로24길 11',
  '웰픽스 / 경북 칠곡군 지천면 신동로6길 29',
  '강산PNS  / 울산 울주군 언양읍 반천산업로 219-13',
  'JCT성진 / 경북 경주시 외동읍 석계평리길 28-78',
  '누리ECS / 대구 달성군 다사읍 세천로1길 181',
  'NKS / 부산광역시 기장군 정관읍 달산리 1113-3',
  '미래테크 / 대구 서구 국채보상로3길 34-1',
  '지성솔루션 / 울산광역시 북구 매곡산업6길  17-1',
  '삼진포장(경주) / 경주시 천북면 천강로 257-10',
  '아자텍 / 대구 북구 검단동 1716',
  '엠디아이테크놀로지 / 울산시 울주군 상북면 길천산업로 105-69',
  '우림테크 / 대구시 달서구 호산로 14',
  '삼진포장 (화성) / 경기도 화성시 마도로 613-83',
];

// --- SQLite Setup ---
const dbFilePath = process.env.SQLITE_DB_PATH
  ? path.resolve(process.env.SQLITE_DB_PATH)
  : path.resolve(process.cwd(), 'data', 'dispatch_ledger.db');

fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
const db = new DatabaseSync(dbFilePath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS dispatches (
    id TEXT PRIMARY KEY,
    no INTEGER NOT NULL,
    dispatch_status TEXT NOT NULL DEFAULT '',
    request_date TEXT NOT NULL,
    loading_date TEXT NOT NULL,
    loading_time TEXT NOT NULL DEFAULT '',
    unloading_date TEXT NOT NULL DEFAULT '',
    unloading_time TEXT NOT NULL DEFAULT '',
    requester TEXT NOT NULL,
    contact TEXT NOT NULL DEFAULT '',
    item_category TEXT NOT NULL,
    item_name TEXT NOT NULL,
    plt_count INTEGER NOT NULL DEFAULT 0,
    jig_spec TEXT NOT NULL DEFAULT '-',
    jig_qty INTEGER NOT NULL DEFAULT 0,
    total_weight_kg REAL NOT NULL DEFAULT 0,
    origin TEXT NOT NULL,
    origin_address TEXT NOT NULL DEFAULT '',
    origin_manager TEXT NOT NULL DEFAULT '',
    origin_phone TEXT NOT NULL DEFAULT '',
    waypoints TEXT NOT NULL DEFAULT '-',
    waypoints_address TEXT NOT NULL DEFAULT '',
    waypoints_phone TEXT NOT NULL DEFAULT '',
    waypoints_manager TEXT NOT NULL DEFAULT '',
    destination TEXT NOT NULL,
    destination_address TEXT NOT NULL DEFAULT '',
    destination_phone TEXT NOT NULL DEFAULT '',
    destination_manager TEXT NOT NULL DEFAULT '',
    requested_tonnage TEXT NOT NULL,
    requested_body_type TEXT NOT NULL,
    vehicle_count INTEGER NOT NULL DEFAULT 1,
    confirmed_tonnage TEXT NOT NULL DEFAULT '검증대기',
    loading_method TEXT NOT NULL,
    is_urgent_exception INTEGER NOT NULL DEFAULT 0,
    urgent_approver TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

function ensureDispatchSiteColumns(): void {
  const cols = db.prepare('PRAGMA table_info(dispatches)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  const additions: Array<[string, string]> = [
    ['dispatch_status', "TEXT NOT NULL DEFAULT ''"],
    ['origin_address', "TEXT NOT NULL DEFAULT ''"],
    ['origin_manager', "TEXT NOT NULL DEFAULT ''"],
    ['origin_phone', "TEXT NOT NULL DEFAULT ''"],
    ['waypoints_address', "TEXT NOT NULL DEFAULT ''"],
    ['waypoints_phone', "TEXT NOT NULL DEFAULT ''"],
    ['waypoints_manager', "TEXT NOT NULL DEFAULT ''"],
    ['destination_address', "TEXT NOT NULL DEFAULT ''"],
    ['destination_phone', "TEXT NOT NULL DEFAULT ''"],
    ['destination_manager', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, def] of additions) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE dispatches ADD COLUMN ${col} ${def};`);
    }
  }
}

ensureDispatchSiteColumns();
db.prepare("UPDATE dispatches SET dispatch_status = '배차대기' WHERE dispatch_status = '배차수정'").run();
db.prepare("UPDATE dispatches SET dispatch_status = '배차완료' WHERE dispatch_status = '배차확정'").run();

// --- Monthly Numbering Helpers ---
function getDispatchMonthKey(entry: Pick<DispatchRecord, 'loadingDate' | 'requestDate'>): string {
  const raw = (entry.loadingDate || entry.requestDate || '').trim();
  if (/^\d{4}-\d{2}/.test(raw)) return raw.slice(0, 7);
  return '미지정';
}

function formatDispatchMonthLabel(entry: Pick<DispatchRecord, 'loadingDate' | 'requestDate'>): string {
  const key = getDispatchMonthKey(entry);
  if (key === '미지정') return '미지정';
  return `${key.slice(2, 4)}.${key.slice(5, 7)}`;
}

function parseConsolidatedRef(
  confirmedTonnage: string
): { monthLabel?: string; targetNo: number } | null {
  const match = confirmedTonnage.trim().match(/^합차\((?:(\d{2}\.\d{2}|미지정)-)?NO\.(\d+)\)$/);
  if (!match) return null;
  return {
    monthLabel: match[1] || undefined,
    targetNo: Number(match[2]),
  };
}

function formatConsolidatedTonnage(
  entry: Pick<DispatchRecord, 'loadingDate' | 'requestDate'>,
  anchor: Pick<DispatchRecord, 'no' | 'loadingDate' | 'requestDate'>
): string {
  if (getDispatchMonthKey(entry) === getDispatchMonthKey(anchor)) {
    return `합차(NO.${anchor.no})`;
  }
  return `합차(${formatDispatchMonthLabel(anchor)}-NO.${anchor.no})`;
}

function renumberDispatchesByMonth(entries: DispatchRecord[]): DispatchRecord[] {
  const anchorIdByEntryId = new Map<string, string>();
  for (const entry of entries) {
    const parsed = parseConsolidatedRef(entry.confirmedTonnage);
    if (!parsed) continue;
    const targetMonthLabel = parsed.monthLabel || formatDispatchMonthLabel(entry);
    const exactAnchor = entries.find(
      (candidate) =>
        candidate.id !== entry.id &&
        candidate.no === parsed.targetNo &&
        formatDispatchMonthLabel(candidate) === targetMonthLabel
    );
    const fallbackAnchor =
      exactAnchor ||
      entries.find((candidate) => candidate.id !== entry.id && candidate.no === parsed.targetNo);
    if (fallbackAnchor) {
      anchorIdByEntryId.set(entry.id, fallbackAnchor.id);
    }
  }

  const grouped = new Map<string, DispatchRecord[]>();
  for (const entry of entries) {
    const monthKey = getDispatchMonthKey(entry);
    const bucket = grouped.get(monthKey);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(monthKey, [entry]);
    }
  }

  const sortedMonthKeys = Array.from(grouped.keys()).sort((a, b) => {
    if (a === '미지정') return 1;
    if (b === '미지정') return -1;
    return a.localeCompare(b);
  });

  const renumbered: DispatchRecord[] = [];
  for (const monthKey of sortedMonthKeys) {
    const bucket = grouped.get(monthKey) || [];
    bucket.forEach((entry, idx) => {
      renumbered.push({
        ...entry,
        no: idx + 1,
      });
    });
  }

  const byId = new Map(renumbered.map((e) => [e.id, e]));
  return renumbered.map((entry) => {
    const parsed = parseConsolidatedRef(entry.confirmedTonnage);
    if (!parsed) return entry;
    const anchorId = anchorIdByEntryId.get(entry.id);
    const anchor = anchorId ? byId.get(anchorId) : undefined;
    if (!anchor) {
      return {
        ...entry,
        confirmedTonnage: '검증대기',
      };
    }
    return {
      ...entry,
      confirmedTonnage: formatConsolidatedTonnage(entry, anchor),
    };
  });
}

// --- Dispatch DB Queries ---
interface DispatchRow {
  id: string;
  no: number;
  dispatch_status: string;
  request_date: string;
  loading_date: string;
  loading_time: string;
  unloading_date: string;
  unloading_time: string;
  requester: string;
  contact: string;
  item_category: string;
  item_name: string;
  plt_count: number;
  jig_spec: string;
  jig_qty: number;
  total_weight_kg: number;
  origin: string;
  origin_address: string;
  origin_manager: string;
  origin_phone: string;
  waypoints: string;
  waypoints_address: string;
  waypoints_phone: string;
  waypoints_manager: string;
  destination: string;
  destination_address: string;
  destination_phone: string;
  destination_manager: string;
  requested_tonnage: string;
  requested_body_type: string;
  vehicle_count: number;
  confirmed_tonnage: string;
  loading_method: string;
  is_urgent_exception: number;
  urgent_approver: string;
  notes: string;
}

function rowToRecord(row: DispatchRow): DispatchRecord {
  return {
    id: row.id,
    no: row.no,
    dispatchStatus: row.dispatch_status,
    requestDate: row.request_date,
    loadingDate: row.loading_date,
    loadingTime: row.loading_time,
    unloadingDate: row.unloading_date,
    unloadingTime: row.unloading_time,
    requester: row.requester,
    contact: row.contact,
    itemCategory: row.item_category,
    itemName: row.item_name,
    pltCount: row.plt_count,
    jigSpec: row.jig_spec,
    jigQty: row.jig_qty,
    totalWeightKg: row.total_weight_kg,
    origin: row.origin,
    originAddress: row.origin_address,
    originManager: row.origin_manager,
    originPhone: row.origin_phone,
    waypoints: row.waypoints,
    waypointsAddress: row.waypoints_address,
    waypointsPhone: row.waypoints_phone,
    waypointsManager: row.waypoints_manager,
    destination: row.destination,
    destinationAddress: row.destination_address,
    destinationPhone: row.destination_phone,
    destinationManager: row.destination_manager,
    requestedTonnage: row.requested_tonnage,
    requestedBodyType: row.requested_body_type,
    vehicleCount: row.vehicle_count,
    confirmedTonnage: row.confirmed_tonnage,
    loadingMethod: row.loading_method,
    isUrgentException: Boolean(row.is_urgent_exception),
    urgentApprover: row.urgent_approver,
    notes: row.notes,
  };
}

const selectAllDispatchesStmt = db.prepare(`
  SELECT id, no, dispatch_status, request_date, loading_date, loading_time, unloading_date, unloading_time,
         requester, contact, item_category, item_name, plt_count, jig_spec, jig_qty,
         total_weight_kg, origin, origin_address, origin_manager, origin_phone, waypoints, waypoints_address,
         waypoints_phone, waypoints_manager, destination, destination_address, destination_phone,
         destination_manager, requested_tonnage, requested_body_type, vehicle_count,
         confirmed_tonnage, loading_method, is_urgent_exception, urgent_approver, notes
  FROM dispatches
  ORDER BY sort_order ASC, rowid ASC
`);

const insertDispatchStmt = db.prepare(`
  INSERT INTO dispatches (
    id, no, dispatch_status, request_date, loading_date, loading_time, unloading_date, unloading_time,
    requester, contact, item_category, item_name, plt_count, jig_spec, jig_qty,
    total_weight_kg, origin, origin_address, origin_manager, origin_phone, waypoints, waypoints_address,
    waypoints_phone, waypoints_manager, destination, destination_address, destination_phone,
    destination_manager, requested_tonnage, requested_body_type, vehicle_count,
    confirmed_tonnage, loading_method, is_urgent_exception, urgent_approver, notes,
    sort_order, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const updateDispatchNumberingStmt = db.prepare(`
  UPDATE dispatches SET no = ?, confirmed_tonnage = ?, sort_order = ?, updated_at = ? WHERE id = ?
`);

function getAllDispatches(): DispatchRecord[] {
  const rows = selectAllDispatchesStmt.all() as unknown as DispatchRow[];
  return rows.map(rowToRecord);
}

function syncRenumberedDispatchesInTx(): DispatchRecord[] {
  const current = getAllDispatches();
  const renumbered = renumberDispatchesByMonth(current);
  const now = Date.now();
  renumbered.forEach((entry, idx) => {
    updateDispatchNumberingStmt.run(entry.no, entry.confirmedTonnage, idx, now, entry.id);
  });
  return renumbered;
}

function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function checkpointDb(): void {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Ignore checkpoint errors when busy
  }
}

function isUserModified(): boolean {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'has_user_changes'")
    .get() as { value: string } | undefined;
  return row?.value === '1';
}

function markUserModifiedInTx(now = Date.now()): void {
  db.prepare(
    "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('has_user_changes', '1', ?)"
  ).run(now);
}

function seedInitialDispatchesIfNeeded(): void {
  const seeded = db
    .prepare("SELECT value FROM app_settings WHERE key = 'seeded_dispatches'")
    .get() as { value: string } | undefined;
  if (seeded?.value === '1') return;

  withTransaction(() => {
    const again = db
      .prepare("SELECT value FROM app_settings WHERE key = 'seeded_dispatches'")
      .get() as { value: string } | undefined;
    if (again?.value === '1') return;

    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM dispatches').get() as { cnt: number };
    const now = Date.now();
    if (countRow.cnt === 0) {
      const normalized = renumberDispatchesByMonth(INITIAL_DISPATCHES);
      normalized.forEach((d, idx) => {
        insertDispatchStmt.run(
          d.id,
          d.no,
          d.dispatchStatus,
          d.requestDate,
          d.loadingDate,
          d.loadingTime,
          d.unloadingDate,
          d.unloadingTime,
          d.requester,
          d.contact,
          d.itemCategory,
          d.itemName,
          d.pltCount,
          d.jigSpec,
          d.jigQty,
          d.totalWeightKg,
          d.origin,
          d.originAddress,
          d.originManager,
          d.originPhone,
          d.waypoints,
          d.waypointsAddress,
          d.waypointsPhone,
          d.waypointsManager,
          d.destination,
          d.destinationAddress,
          d.destinationPhone,
          d.destinationManager,
          d.requestedTonnage,
          d.requestedBodyType,
          d.vehicleCount,
          d.confirmedTonnage,
          d.loadingMethod,
          d.isUrgentException ? 1 : 0,
          d.urgentApprover,
          d.notes,
          idx,
          now,
          now
        );
      });
    }
    db.prepare(
      "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('seeded_dispatches', '1', ?)"
    ).run(now);
  });
}

function sanitizePresetList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 200);
    if (!trimmed || trimmed === '__CUSTOM__' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    cleaned.push(trimmed);
    if (cleaned.length >= 500) break;
  }
  return cleaned;
}

interface AppPresets {
  requesters: string[];
  originManagers: string[];
  waypointManagers: string[];
  destinationManagers: string[];
  locations: string[];
  categories: string[];
  tonnages: string[];
  bodyTypes: string[];
  notesLabel: string;
  itemNameLabel: string;
}

function readPresetSetting(key: string, fallback: string[]): string[] {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row?.value) return [...fallback];
  try {
    return sanitizePresetList(JSON.parse(row.value), fallback);
  } catch {
    return [...fallback];
  }
}

function getPresets(): AppPresets {
  const notesRow = db
    .prepare("SELECT value FROM app_settings WHERE key = 'notes_label'")
    .get() as { value: string } | undefined;
  const notesLabel =
    notesRow?.value && notesRow.value.trim() ? notesRow.value.trim() : DEFAULT_NOTES_LABEL;

  const itemNameRow = db
    .prepare("SELECT value FROM app_settings WHERE key = 'item_name_label'")
    .get() as { value: string } | undefined;
  const itemNameLabel =
    itemNameRow?.value && itemNameRow.value.trim()
      ? itemNameRow.value.trim()
      : DEFAULT_ITEM_NAME_LABEL;

  const requesters = readPresetSetting('requester_presets', DEFAULT_REQUESTERS);
  const siteManagers = readPresetSetting('origin_manager_presets', DEFAULT_SITE_MANAGERS);

  return {
    requesters,
    originManagers: siteManagers,
    waypointManagers: siteManagers,
    destinationManagers: siteManagers,
    locations: readPresetSetting('location_presets', DEFAULT_LOCATIONS),
    categories: readPresetSetting('category_presets', DEFAULT_CATEGORIES),
    tonnages: readPresetSetting('tonnage_presets', DEFAULT_TONNAGES),
    bodyTypes: readPresetSetting('body_type_presets', DEFAULT_BODY_TYPES),
    notesLabel,
    itemNameLabel,
  };
}

function seedPresetsIfNeeded(): void {
  const now = Date.now();
  const seeds: Array<[string, string]> = [
    ['requester_presets', JSON.stringify(DEFAULT_REQUESTERS)],
    ['origin_manager_presets', JSON.stringify(DEFAULT_SITE_MANAGERS)],
    ['waypoint_manager_presets', JSON.stringify(DEFAULT_SITE_MANAGERS)],
    ['destination_manager_presets', JSON.stringify(DEFAULT_SITE_MANAGERS)],
    ['location_presets', JSON.stringify(DEFAULT_LOCATIONS)],
    ['category_presets', JSON.stringify(DEFAULT_CATEGORIES)],
    ['tonnage_presets', JSON.stringify(DEFAULT_TONNAGES)],
    ['body_type_presets', JSON.stringify(DEFAULT_BODY_TYPES)],
    ['notes_label', DEFAULT_NOTES_LABEL],
    ['item_name_label', DEFAULT_ITEM_NAME_LABEL],
  ];
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)'
  );
  for (const [k, v] of seeds) {
    stmt.run(k, v, now);
  }

  // Upgrade untouched legacy tonnage presets to the new standard tonnage list
  try {
    const existingRow = db
      .prepare("SELECT value FROM app_settings WHERE key = 'tonnage_presets'")
      .get() as { value: string } | undefined;
    if (existingRow) {
      const parsed = JSON.parse(existingRow.value);
      const legacyDefault = ['1톤', '2.5톤', '3.5톤', '5톤', '5톤 축/플러스'];
      if (
        Array.isArray(parsed) &&
        parsed.length === legacyDefault.length &&
        parsed.every((item, idx) => item === legacyDefault[idx])
      ) {
        db.prepare('UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?').run(
          JSON.stringify(DEFAULT_TONNAGES),
          now,
          'tonnage_presets'
        );
      }
    }
  } catch {
    // Ignore invalid JSON in existing settings
  }
}

seedInitialDispatchesIfNeeded();
seedPresetsIfNeeded();

// --- Auth & Password Security Helpers ---
const SESSION_PROMPT_MS = Math.max(
  1000,
  Number(process.env.SESSION_PROMPT_MS) || 15 * 60 * 1000
);
const SESSION_GRACE_MS = Math.max(
  1000,
  Number(process.env.SESSION_GRACE_MS) || 2 * 60 * 1000
);
const SESSION_TTL_MS = SESSION_PROMPT_MS + SESSION_GRACE_MS;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function getEnvAccessPassword(): string {
  return (process.env.APP_ACCESS_PASSWORD || '').trim();
}

function getStoredPasswordHash(): string | null {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'access_password_hash'")
    .get() as { value: string } | undefined;
  return row?.value || null;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expectedBuf = Buffer.from(hexHash, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function verifyAccessPassword(candidate: string): boolean {
  const envPass = getEnvAccessPassword();
  if (envPass) {
    const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    const b = crypto.createHash('sha256').update(envPass, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  }
  const storedHash = getStoredPasswordHash();
  if (!storedHash) return false;
  return verifyPasswordHash(candidate, storedHash);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

interface SessionGrant {
  token: string;
  promptAfterMs: number;
  graceMs: number;
  expiresAt: number;
}

function createSession(): SessionGrant {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)').run(
    hashToken(rawToken),
    now,
    expiresAt
  );
  return {
    token: rawToken,
    promptAfterMs: SESSION_PROMPT_MS,
    graceMs: SESSION_GRACE_MS,
    expiresAt,
  };
}

function extendSession(token: string): Omit<SessionGrant, 'token'> | null {
  const now = Date.now();
  const tokenHash = hashToken(token);
  const row = db
    .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { expires_at: number } | undefined;
  if (!row || row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(expiresAt, tokenHash);
  return {
    promptAfterMs: SESSION_PROMPT_MS,
    graceMs: SESSION_GRACE_MS,
    expiresAt,
  };
}

function extractBearerToken(req: Request): string | null {
  const auth = req.header('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

function getValidSessionExpiresAt(token: string | null): number | null {
  if (!token) return null;
  const now = Date.now();
  const tokenHash = hashToken(token);
  const row = db
    .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return row.expires_at;
}

function isTokenValid(token: string | null): boolean {
  return getValidSessionExpiresAt(token) !== null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!isTokenValid(token)) {
    res.status(401).json({ error: '접속 인증이 필요합니다. 비밀번호를 입력해 주세요.' });
    return;
  }
  next();
}

function validatePasswordFormat(password: unknown): string | null {
  if (typeof password !== 'string') return '비밀번호 형식이 올바르지 않습니다.';
  const trimmed = password.trim();
  if (trimmed.length < 4 || trimmed.length > 128) {
    return '비밀번호는 공백 제외 4자 이상 128자 이하로 입력해 주세요.';
  }
  return null;
}

function getClientKey(req: Request): string {
  return req.ip || 'unknown';
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry) return true;
  if (entry.resetAt <= now) {
    loginFailures.delete(key);
    return true;
  }
  return entry.count < MAX_LOGIN_FAILURES;
}

function recordFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || entry.resetAt <= now) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailures(key: string): void {
  loginFailures.delete(key);
}

// --- Input Sanitization for Dispatch Payloads ---
function readStr(val: unknown, fallback = '', maxLen = 300): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function readNum(val: unknown, fallback = 0, min = 0, max = 1_000_000): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function parseDispatchInput(
  body: Record<string, unknown>,
  isRestore = false
): {
  ok: true;
  data: Omit<DispatchRecord, 'id' | 'no'>;
} | {
  ok: false;
  error: string;
} {
  const todayIso = new Date().toISOString().slice(0, 10);
  const rawLoadingDate = readStr(body.loadingDate, '', 20);
  const rawRequestDate = readStr(body.requestDate, '', 20);
  const loadingDate = rawLoadingDate || (isRestore ? rawRequestDate || todayIso : '');
  const requestDate = rawRequestDate || loadingDate || todayIso;
  const requester = readStr(body.requester, '', 80) || (isRestore ? '미지정' : '');
  const itemName = readStr(body.itemName, '', 200) || (isRestore ? '품목 미입력' : '');
  const origin = readStr(body.origin, '', 120) || (isRestore ? '-' : '');
  const destination = readStr(body.destination, '', 120) || (isRestore ? '-' : '');

  if (!loadingDate || !requester || !itemName || !origin || !destination) {
    return {
      ok: false,
      error: '상차일, 요청자, 품명, 출발지, 도착지는 필수 항목입니다.',
    };
  }

  const rawStatus = readStr(body.dispatchStatus, '', 20);
  const allowedStatuses = new Set(['', '배차완료', '배차취소', '배차대기']);
  const dispatchStatus = allowedStatuses.has(rawStatus) ? rawStatus : '';

  return {
    ok: true,
    data: {
      dispatchStatus,
      requestDate,
      loadingDate,
      loadingTime: readStr(body.loadingTime, '', 40),
      unloadingDate: readStr(body.unloadingDate, loadingDate, 20),
      unloadingTime: readStr(body.unloadingTime, '', 40),
      requester,
      contact: readStr(body.contact, '', 80),
      itemCategory: readStr(body.itemCategory, '부품', 40) || '부품',
      itemName,
      pltCount: Math.round(readNum(body.pltCount, 0, 0, 500)),
      jigSpec: readStr(body.jigSpec, '-', 80) || '-',
      jigQty: Math.round(readNum(body.jigQty, 0, 0, 100)),
      totalWeightKg: readNum(body.totalWeightKg, 0, 0, 100_000),
      origin,
      originAddress: readStr(body.originAddress, '', 200),
      originManager: readStr(body.originManager, '', 80),
      originPhone: readStr(body.originPhone, '', 80),
      waypoints: readStr(body.waypoints, '-', 200) || '-',
      waypointsAddress: readStr(body.waypointsAddress, '', 400),
      waypointsPhone: readStr(body.waypointsPhone, '', 200),
      waypointsManager: readStr(body.waypointsManager, '', 200),
      destination,
      destinationAddress: readStr(body.destinationAddress, '', 200),
      destinationPhone: readStr(body.destinationPhone, '', 80),
      destinationManager: readStr(body.destinationManager, '', 80),
      requestedTonnage: readStr(body.requestedTonnage, '1톤', 40) || '1톤',
      requestedBodyType: readStr(body.requestedBodyType, '카고', 40) || '카고',
      vehicleCount: Math.max(1, Math.round(readNum(body.vehicleCount, 1, 1, 99))),
      confirmedTonnage: readStr(body.confirmedTonnage, '검증대기', 60) || '검증대기',
      loadingMethod: readStr(body.loadingMethod, '지게차', 40) || '지게차',
      isUrgentException: Boolean(body.isUrgentException),
      urgentApprover: readStr(body.urgentApprover, '', 80),
      notes: readStr(body.notes, '', 500),
    },
  };
}

// --- Express App & Real-Time WebSocket Server ---
interface AuthedWsClient {
  tokenHash: string;
  expiresAt: number;
  isAlive: boolean;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const authedClients = new Map<WebSocket, AuthedWsClient>();

  function closeWsByTokenHash(targetHash: string, reason: string): void {
    for (const [ws, client] of authedClients.entries()) {
      if (client.tokenHash === targetHash) {
        authedClients.delete(ws);
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'session:expired', reason }));
          }
          ws.close(4401, reason);
        } catch {
          // Ignore close errors
        }
      }
    }
  }

  function closeAllWsExceptTokenHash(keepHash: string | null, reason: string): void {
    for (const [ws, client] of authedClients.entries()) {
      if (keepHash && client.tokenHash === keepHash) continue;
      authedClients.delete(ws);
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'session:expired', reason }));
        }
        ws.close(4401, reason);
      } catch {
        // Ignore close errors
      }
    }
  }

  function updateWsExpiry(tokenHash: string, expiresAt: number): void {
    for (const client of authedClients.values()) {
      if (client.tokenHash === tokenHash) {
        client.expiresAt = expiresAt;
      }
    }
  }

  function pruneExpiredWsClients(): void {
    const now = Date.now();
    for (const [ws, client] of authedClients.entries()) {
      if (client.expiresAt <= now) {
        authedClients.delete(ws);
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'session:expired', reason: 'session_expired' }));
          }
          ws.close(4401, 'session_expired');
        } catch {
          // Ignore close errors
        }
      }
    }
  }

  function broadcastToAuthed(payload: Record<string, unknown>): void {
    pruneExpiredWsClients();
    if (authedClients.size === 0) return;
    const serialized = JSON.stringify(payload);
    for (const ws of authedClients.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  function broadcastDispatches(entries: DispatchRecord[], hasUserChanges = true): void {
    broadcastToAuthed({ type: 'dispatches:sync', entries, hasUserChanges });
  }

  function broadcastPresets(presets: AppPresets): void {
    broadcastToAuthed({ type: 'presets:sync', presets });
  }

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const authTimeout = setTimeout(() => {
      if (!authedClients.has(ws)) {
        try {
          ws.close(4401, 'auth_timeout');
        } catch {
          // Ignore close errors
        }
      }
    }, 5000);

    ws.on('pong', () => {
      const client = authedClients.get(ws);
      if (client) client.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!authedClients.has(ws)) {
        if (msg?.type !== 'auth' || typeof msg.token !== 'string') {
          return;
        }
        const expiresAt = getValidSessionExpiresAt(msg.token.trim());
        clearTimeout(authTimeout);
        if (!expiresAt) {
          try {
            ws.send(JSON.stringify({ type: 'auth:error', error: '접속 인증이 만료되었거나 유효하지 않습니다.' }));
            ws.close(4401, 'unauthorized');
          } catch {
            // Ignore close errors
          }
          return;
        }
        const tokenHash = hashToken(msg.token.trim());
        authedClients.set(ws, { tokenHash, expiresAt, isAlive: true });
        try {
          ws.send(JSON.stringify({ type: 'auth:ok', expiresAt }));
          ws.send(
            JSON.stringify({
              type: 'dispatches:sync',
              entries: getAllDispatches(),
              hasUserChanges: isUserModified(),
            })
          );
          ws.send(JSON.stringify({ type: 'presets:sync', presets: getPresets() }));
        } catch {
          // Ignore send errors
        }
        return;
      }

      if (msg?.type === 'ping') {
        try {
          ws.send(JSON.stringify({ type: 'pong' }));
        } catch {
          // Ignore send errors
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      authedClients.delete(ws);
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      authedClients.delete(ws);
    });
  });

  const wsHeartbeatInterval = setInterval(() => {
    pruneExpiredWsClients();
    for (const [ws, client] of authedClients.entries()) {
      if (!client.isAlive) {
        authedClients.delete(ws);
        ws.terminate();
        continue;
      }
      client.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  httpServer.on('close', () => {
    clearInterval(wsHeartbeatInterval);
    wss.close();
  });

  // Auth status
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const envManaged = Boolean(getEnvAccessPassword());
    const initialized = envManaged || Boolean(getStoredPasswordHash());
    const expiresAt = initialized ? getValidSessionExpiresAt(extractBearerToken(req)) : null;
    res.json({
      initialized,
      envManaged,
      authenticated: expiresAt !== null,
      promptAfterMs: SESSION_PROMPT_MS,
      graceMs: SESSION_GRACE_MS,
      expiresAt,
    });
  });

  // One-time initial password setup (only when no env password and no DB password exist)
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getEnvAccessPassword()) {
      res.status(409).json({ error: '서버 환경변수 비밀번호가 이미 설정되어 있습니다.' });
      return;
    }
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const formatError = validatePasswordFormat(rawPassword);
    if (formatError) {
      res.status(400).json({ error: formatError });
      return;
    }

    const passwordHash = hashPassword(rawPassword);
    const now = Date.now();
    const claimed = withTransaction(() => {
      const existing = getStoredPasswordHash();
      if (existing) return false;
      db.prepare(
        "INSERT INTO app_settings (key, value, updated_at) VALUES ('access_password_hash', ?, ?)"
      ).run(passwordHash, now);
      return true;
    });

    if (!claimed) {
      res.status(409).json({ error: '이미 접속 비밀번호가 설정되어 있습니다. 비밀번호를 입력해 접속하세요.' });
      return;
    }

    const session = createSession();
    res.status(201).json({ ...session, envManaged: false });
  });

  // Login with password
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (!checkRateLimit(clientKey)) {
      res.status(429).json({ error: '비밀번호 입력 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    const envManaged = Boolean(getEnvAccessPassword());
    const initialized = envManaged || Boolean(getStoredPasswordHash());
    if (!initialized) {
      res.status(400).json({ error: '초기 접속 비밀번호를 먼저 설정해 주세요.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password || !verifyAccessPassword(password)) {
      recordFailure(clientKey);
      res.status(401).json({ error: '비밀번호가 일치하지 않습니다.' });
      return;
    }

    clearFailures(clientKey);
    const session = createSession();
    res.json({ ...session, envManaged });
  });

  // Extend active session (after 15-minute confirmation popup)
  app.post('/api/auth/extend', requireAuth, (req: Request, res: Response) => {
    const token = extractBearerToken(req)!;
    const extended = extendSession(token);
    if (!extended) {
      res.status(401).json({ error: '접속 세션이 이미 만료되었습니다. 비밀번호를 다시 입력해 주세요.' });
      return;
    }
    updateWsExpiry(hashToken(token), extended.expiresAt);
    res.json({ ok: true, ...extended });
  });

  // Change user access password (requires valid current session)
  app.put('/api/auth/password', requireAuth, (req: Request, res: Response) => {
    if (getEnvAccessPassword()) {
      res.status(400).json({
        error: '현재 서버 환경변수(APP_ACCESS_PASSWORD)로 비밀번호가 고정되어 있어 앱에서 변경할 수 없습니다.',
      });
      return;
    }

    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

    if (!currentPassword || !verifyAccessPassword(currentPassword)) {
      res.status(401).json({ error: '현재 비밀번호가 일치하지 않습니다.' });
      return;
    }

    const formatError = validatePasswordFormat(newPassword);
    if (formatError) {
      res.status(400).json({ error: formatError });
      return;
    }

    const nextHash = hashPassword(newPassword);
    const now = Date.now();
    const currentToken = extractBearerToken(req);
    const currentHash = currentToken ? hashToken(currentToken) : null;

    withTransaction(() => {
      db.prepare(
        "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('access_password_hash', ?, ?)"
      ).run(nextHash, now);
      if (currentHash) {
        db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(currentHash);
      } else {
        db.prepare('DELETE FROM sessions').run();
      }
    });

    closeAllWsExceptTokenHash(currentHash, 'password_changed');
    res.json({ ok: true });
  });

  // Logout / lock session
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      const tokenHash = hashToken(token);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      closeWsByTokenHash(tokenHash, 'logged_out');
    }
    res.json({ ok: true });
  });

  // --- Protected Dispatch Ledger Endpoints ---
  app.get('/api/dispatches', requireAuth, (_req: Request, res: Response) => {
    res.json({ entries: getAllDispatches(), hasUserChanges: isUserModified() });
  });

  app.post('/api/dispatches', requireAuth, (req: Request, res: Response) => {
    const parsed = parseDispatchInput((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const id = `disp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const d = parsed.data;
    const now = Date.now();

    const entries = withTransaction(() => {
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM dispatches')
        .get() as { max_order: number };
      const nextSort = maxOrderRow.max_order + 1;

      insertDispatchStmt.run(
        id,
        nextSort + 1,
        d.dispatchStatus || '배차대기',
        d.requestDate,
        d.loadingDate,
        d.loadingTime,
        d.unloadingDate,
        d.unloadingTime,
        d.requester,
        d.contact,
        d.itemCategory,
        d.itemName,
        d.pltCount,
        d.jigSpec,
        d.jigQty,
        d.totalWeightKg,
        d.origin,
        d.originAddress,
        d.originManager,
        d.originPhone,
        d.waypoints,
        d.waypointsAddress,
        d.waypointsPhone,
        d.waypointsManager,
        d.destination,
        d.destinationAddress,
        d.destinationPhone,
        d.destinationManager,
        d.requestedTonnage,
        d.requestedBodyType,
        d.vehicleCount,
        d.confirmedTonnage,
        d.loadingMethod,
        d.isUrgentException ? 1 : 0,
        d.urgentApprover,
        d.notes,
        nextSort,
        now,
        now
      );
      markUserModifiedInTx(now);
      return syncRenumberedDispatchesInTx();
    });

    checkpointDb();
    broadcastDispatches(entries);
    res.status(201).json({ entries, createdId: id });
  });

  app.put('/api/dispatches/:id', requireAuth, (req: Request, res: Response) => {
    const id = readStr(req.params.id, '', 100);
    const parsed = parseDispatchInput((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const d = parsed.data;
    const now = Date.now();

    const entries = withTransaction(() => {
      const existing = db.prepare('SELECT id FROM dispatches WHERE id = ?').get(id) as
        | { id: string }
        | undefined;
      if (!existing) return null;

      db.prepare(`
        UPDATE dispatches SET
          dispatch_status = ?, request_date = ?, loading_date = ?, loading_time = ?, unloading_date = ?,
          unloading_time = ?, requester = ?, contact = ?, item_category = ?, item_name = ?,
          plt_count = ?, jig_spec = ?, jig_qty = ?, total_weight_kg = ?, origin = ?,
          origin_address = ?, origin_manager = ?, origin_phone = ?, waypoints = ?, waypoints_address = ?,
          waypoints_phone = ?, waypoints_manager = ?, destination = ?, destination_address = ?,
          destination_phone = ?, destination_manager = ?, requested_tonnage = ?, requested_body_type = ?,
          vehicle_count = ?, confirmed_tonnage = ?, loading_method = ?,
          is_urgent_exception = ?, urgent_approver = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        d.dispatchStatus,
        d.requestDate,
        d.loadingDate,
        d.loadingTime,
        d.unloadingDate,
        d.unloadingTime,
        d.requester,
        d.contact,
        d.itemCategory,
        d.itemName,
        d.pltCount,
        d.jigSpec,
        d.jigQty,
        d.totalWeightKg,
        d.origin,
        d.originAddress,
        d.originManager,
        d.originPhone,
        d.waypoints,
        d.waypointsAddress,
        d.waypointsPhone,
        d.waypointsManager,
        d.destination,
        d.destinationAddress,
        d.destinationPhone,
        d.destinationManager,
        d.requestedTonnage,
        d.requestedBodyType,
        d.vehicleCount,
        d.confirmedTonnage,
        d.loadingMethod,
        d.isUrgentException ? 1 : 0,
        d.urgentApprover,
        d.notes,
        now,
        id
      );
      markUserModifiedInTx(now);
      return syncRenumberedDispatchesInTx();
    });

    if (!entries) {
      res.status(404).json({ error: '수정할 배차 내역을 찾을 수 없습니다.' });
      return;
    }

    checkpointDb();
    broadcastDispatches(entries);
    res.json({ entries });
  });

  app.patch('/api/dispatches/:id/confirmed', requireAuth, (req: Request, res: Response) => {
    const id = readStr(req.params.id, '', 100);
    const confirmed = readStr(req.body?.confirmedTonnage, '', 60);
    const noteAppend = readStr(req.body?.noteAppend, '', 300);

    if (!confirmed) {
      res.status(400).json({ error: '확정톤수 값이 필요합니다.' });
      return;
    }

    const now = Date.now();
    const entries = withTransaction(() => {
      const existing = db.prepare('SELECT notes FROM dispatches WHERE id = ?').get(id) as
        | { notes: string }
        | undefined;
      if (!existing) return null;

      const nextNotes = noteAppend
        ? existing.notes
          ? `${existing.notes} / ${noteAppend}`
          : noteAppend
        : existing.notes;

      db.prepare('UPDATE dispatches SET confirmed_tonnage = ?, notes = ?, updated_at = ? WHERE id = ?').run(
        confirmed,
        nextNotes,
        now,
        id
      );
      markUserModifiedInTx(now);
      return getAllDispatches();
    });

    if (!entries) {
      res.status(404).json({ error: '배차 내역을 찾을 수 없습니다.' });
      return;
    }

    checkpointDb();
    broadcastDispatches(entries);
    res.json({ entries });
  });

  app.patch('/api/dispatches/:id/status', requireAuth, (req: Request, res: Response) => {
    const id = readStr(req.params.id, '', 100);
    const rawStatus = typeof req.body?.dispatchStatus === 'string' ? req.body.dispatchStatus.trim() : '';
    const allowedStatuses = new Set(['', '배차완료', '배차취소', '배차대기']);
    if (!allowedStatuses.has(rawStatus)) {
      res.status(400).json({ error: '유효하지 않은 배차상태입니다.' });
      return;
    }

    const now = Date.now();
    const entries = withTransaction(() => {
      const info = db
        .prepare('UPDATE dispatches SET dispatch_status = ?, updated_at = ? WHERE id = ?')
        .run(rawStatus, now, id);
      if (info.changes === 0) return null;
      markUserModifiedInTx(now);
      return getAllDispatches();
    });

    if (!entries) {
      res.status(404).json({ error: '배차 내역을 찾을 수 없습니다.' });
      return;
    }

    checkpointDb();
    broadcastDispatches(entries);
    res.json({ entries });
  });

  app.post('/api/dispatches/:id/consolidate', requireAuth, (req: Request, res: Response) => {
    const id = readStr(req.params.id, '', 100);
    const anchorId = readStr(req.body?.anchorId, '', 100);
    const combinedNote = readStr(req.body?.combinedNote, '', 500);

    if (!anchorId || anchorId === id) {
      res.status(400).json({ error: '합차 기준 차량 정보가 올바르지 않습니다.' });
      return;
    }

    const now = Date.now();
    const entries = withTransaction(() => {
      const all = getAllDispatches();
      const target = all.find((e) => e.id === id);
      const anchor = all.find((e) => e.id === anchorId);
      if (!target || !anchor) return null;

      const label = formatConsolidatedTonnage(target, anchor);
      db.prepare('UPDATE dispatches SET confirmed_tonnage = ?, notes = ?, updated_at = ? WHERE id = ?').run(
        label,
        combinedNote || target.notes,
        now,
        id
      );
      markUserModifiedInTx(now);
      return getAllDispatches();
    });

    if (!entries) {
      res.status(404).json({ error: '합차 대상 배차 내역을 찾을 수 없습니다.' });
      return;
    }

    checkpointDb();
    broadcastDispatches(entries);
    res.json({ entries });
  });

  app.delete('/api/dispatches/:id', requireAuth, (req: Request, res: Response) => {
    const id = readStr(req.params.id, '', 100);
    const result = withTransaction(() => {
      const info = db.prepare('DELETE FROM dispatches WHERE id = ?').run(id);
      if (info.changes === 0) return null;
      markUserModifiedInTx(Date.now());
      return syncRenumberedDispatchesInTx();
    });

    if (!result) {
      res.status(404).json({ error: '삭제할 배차 내역을 찾을 수 없습니다.' });
      return;
    }

    checkpointDb();
    broadcastDispatches(result);
    res.json({ entries: result });
  });

  app.post('/api/dispatches/reset', requireAuth, (_req: Request, res: Response) => {
    const now = Date.now();
    const entries = withTransaction(() => {
      db.prepare('DELETE FROM dispatches').run();
      const normalized = renumberDispatchesByMonth(INITIAL_DISPATCHES);
      normalized.forEach((d, idx) => {
        insertDispatchStmt.run(
          d.id,
          d.no,
          d.dispatchStatus,
          d.requestDate,
          d.loadingDate,
          d.loadingTime,
          d.unloadingDate,
          d.unloadingTime,
          d.requester,
          d.contact,
          d.itemCategory,
          d.itemName,
          d.pltCount,
          d.jigSpec,
          d.jigQty,
          d.totalWeightKg,
          d.origin,
          d.originAddress,
          d.originManager,
          d.originPhone,
          d.waypoints,
          d.waypointsAddress,
          d.waypointsPhone,
          d.waypointsManager,
          d.destination,
          d.destinationAddress,
          d.destinationPhone,
          d.destinationManager,
          d.requestedTonnage,
          d.requestedBodyType,
          d.vehicleCount,
          d.confirmedTonnage,
          d.loadingMethod,
          d.isUrgentException ? 1 : 0,
          d.urgentApprover,
          d.notes,
          idx,
          now,
          now
        );
      });
      markUserModifiedInTx(now);
      return getAllDispatches();
    });

    checkpointDb();
    broadcastDispatches(entries);
    res.json({ entries });
  });

  // --- Protected Presets (Requesters, Locations, Categories, Tonnages, BodyTypes, NotesLabel) ---
  app.get('/api/presets', requireAuth, (_req: Request, res: Response) => {
    res.json(getPresets());
  });

  app.put('/api/presets', requireAuth, (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const hasReq = Array.isArray(body.requesters);
    const hasOrigMgr = Array.isArray(body.originManagers);
    const hasWpMgr = Array.isArray(body.waypointManagers);
    const hasDestMgr = Array.isArray(body.destinationManagers);
    const hasLoc = Array.isArray(body.locations);
    const hasCat = Array.isArray(body.categories);
    const hasTon = Array.isArray(body.tonnages);
    const hasBody = Array.isArray(body.bodyTypes);
    const hasNotesLabel = typeof body.notesLabel === 'string';
    const hasItemNameLabel = typeof body.itemNameLabel === 'string';

    if (
      !hasReq &&
      !hasOrigMgr &&
      !hasWpMgr &&
      !hasDestMgr &&
      !hasLoc &&
      !hasCat &&
      !hasTon &&
      !hasBody &&
      !hasNotesLabel &&
      !hasItemNameLabel
    ) {
      res.status(400).json({ error: '저장할 설정 데이터가 필요합니다.' });
      return;
    }

    const now = Date.now();
    const updated = withTransaction(() => {
      const current = getPresets();
      const nextRequesters = hasReq
        ? sanitizePresetList(body.requesters, current.requesters)
        : current.requesters;
      const siteMgrInput = hasOrigMgr
        ? body.originManagers
        : hasWpMgr
          ? body.waypointManagers
          : hasDestMgr
            ? body.destinationManagers
            : undefined;
      const hasSiteManagers = siteMgrInput !== undefined;
      const nextSiteManagers = hasSiteManagers
        ? sanitizePresetList(siteMgrInput, current.originManagers)
        : current.originManagers;

      const next: AppPresets = {
        requesters: nextRequesters,
        originManagers: nextSiteManagers,
        waypointManagers: nextSiteManagers,
        destinationManagers: nextSiteManagers,
        locations: hasLoc ? sanitizePresetList(body.locations, current.locations) : current.locations,
        categories: hasCat ? sanitizePresetList(body.categories, current.categories) : current.categories,
        tonnages: hasTon ? sanitizePresetList(body.tonnages, current.tonnages) : current.tonnages,
        bodyTypes: hasBody ? sanitizePresetList(body.bodyTypes, current.bodyTypes) : current.bodyTypes,
        notesLabel: hasNotesLabel
          ? readStr(body.notesLabel, DEFAULT_NOTES_LABEL, 80) || DEFAULT_NOTES_LABEL
          : current.notesLabel,
        itemNameLabel: hasItemNameLabel
          ? readStr(body.itemNameLabel, DEFAULT_ITEM_NAME_LABEL, 80) || DEFAULT_ITEM_NAME_LABEL
          : current.itemNameLabel,
      };

      const upsert = db.prepare(
        'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)'
      );
      if (hasReq) {
        upsert.run('requester_presets', JSON.stringify(nextRequesters), now);
      }
      if (hasSiteManagers) {
        const serializedManagers = JSON.stringify(nextSiteManagers);
        upsert.run('origin_manager_presets', serializedManagers, now);
        upsert.run('waypoint_manager_presets', serializedManagers, now);
        upsert.run('destination_manager_presets', serializedManagers, now);
      }
      if (hasLoc) upsert.run('location_presets', JSON.stringify(next.locations), now);
      if (hasCat) upsert.run('category_presets', JSON.stringify(next.categories), now);
      if (hasTon) upsert.run('tonnage_presets', JSON.stringify(next.tonnages), now);
      if (hasBody) upsert.run('body_type_presets', JSON.stringify(next.bodyTypes), now);
      if (hasNotesLabel) upsert.run('notes_label', next.notesLabel, now);
      if (hasItemNameLabel) upsert.run('item_name_label', next.itemNameLabel, now);
      markUserModifiedInTx(now);

      return next;
    });

    checkpointDb();
    broadcastPresets(updated);
    res.json(updated);
  });

  // --- Protected JSON Backup & Restore Endpoints (for redeploy persistence) ---
  app.get('/api/backup', requireAuth, (_req: Request, res: Response) => {
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      dispatches: getAllDispatches(),
      presets: getPresets(),
    });
  });

  app.post('/api/backup/save', requireAuth, (_req: Request, res: Response) => {
    const now = Date.now();
    withTransaction(() => {
      markUserModifiedInTx(now);
    });
    checkpointDb();
    const entries = getAllDispatches();
    const presets = getPresets();
    res.json({
      ok: true,
      savedAt: new Date(now).toISOString(),
      count: entries.length,
      entries,
      presets,
    });
  });

  app.post('/api/backup/restore', requireAuth, (req: Request, res: Response) => {
    const rawBody = req.body;
    const body = (Array.isArray(rawBody) ? { dispatches: rawBody, mode: 'replace' } : rawBody || {}) as Record<string, unknown>;
    const rawDispatches = body.dispatches;
    if (!Array.isArray(rawDispatches)) {
      res.status(400).json({ error: '백업 파일에 배차 내역(dispatches) 배열이 없습니다.' });
      return;
    }
    if (rawDispatches.length > 5000) {
      res.status(400).json({ error: '한 번에 복원할 수 있는 최대 건수(5,000건)를 초과했습니다.' });
      return;
    }

    const mode = body.mode === 'merge' ? 'merge' : 'replace';
    const parsedRecords: Array<{ id: string; data: Omit<DispatchRecord, 'id' | 'no'> }> = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < rawDispatches.length; i += 1) {
      const item = rawDispatches[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        res.status(400).json({ error: `${i + 1}번째 배차 항목 형식이 올바르지 않습니다.` });
        return;
      }
      const itemObj = item as Record<string, unknown>;
      const parsed = parseDispatchInput(itemObj, true);
      if (!parsed.ok) {
        res.status(400).json({ error: `${i + 1}번째 배차 항목 오류: ${parsed.error}` });
        return;
      }

      const rawId = typeof itemObj.id === 'string' ? itemObj.id.trim() : '';
      let recordId =
        /^[a-zA-Z0-9_-]{1,100}$/.test(rawId) && !seenIds.has(rawId)
          ? rawId
          : `disp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${i}`;
      while (seenIds.has(recordId)) {
        recordId = `disp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${i}`;
      }
      seenIds.add(recordId);
      parsedRecords.push({ id: recordId, data: parsed.data });
    }

    const rawPresets =
      body.presets && typeof body.presets === 'object' && !Array.isArray(body.presets)
        ? (body.presets as Record<string, unknown>)
        : null;

    const now = Date.now();
    const { entries, updatedPresets } = withTransaction(() => {
      if (mode === 'replace') {
        db.prepare('DELETE FROM dispatches').run();
      }

      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM dispatches')
        .get() as { max_order: number };
      let nextSort = maxOrderRow.max_order + 1;

      const upsertDispatchStmt = db.prepare(`
        INSERT INTO dispatches (
          id, no, dispatch_status, request_date, loading_date, loading_time, unloading_date, unloading_time,
          requester, contact, item_category, item_name, plt_count, jig_spec, jig_qty,
          total_weight_kg, origin, origin_address, origin_manager, origin_phone, waypoints, waypoints_address,
          waypoints_phone, waypoints_manager, destination, destination_address, destination_phone,
          destination_manager, requested_tonnage, requested_body_type, vehicle_count,
          confirmed_tonnage, loading_method, is_urgent_exception, urgent_approver, notes,
          sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          dispatch_status = excluded.dispatch_status,
          request_date = excluded.request_date,
          loading_date = excluded.loading_date,
          loading_time = excluded.loading_time,
          unloading_date = excluded.unloading_date,
          unloading_time = excluded.unloading_time,
          requester = excluded.requester,
          contact = excluded.contact,
          item_category = excluded.item_category,
          item_name = excluded.item_name,
          plt_count = excluded.plt_count,
          jig_spec = excluded.jig_spec,
          jig_qty = excluded.jig_qty,
          total_weight_kg = excluded.total_weight_kg,
          origin = excluded.origin,
          origin_address = excluded.origin_address,
          origin_manager = excluded.origin_manager,
          origin_phone = excluded.origin_phone,
          waypoints = excluded.waypoints,
          waypoints_address = excluded.waypoints_address,
          waypoints_phone = excluded.waypoints_phone,
          waypoints_manager = excluded.waypoints_manager,
          destination = excluded.destination,
          destination_address = excluded.destination_address,
          destination_phone = excluded.destination_phone,
          destination_manager = excluded.destination_manager,
          requested_tonnage = excluded.requested_tonnage,
          requested_body_type = excluded.requested_body_type,
          vehicle_count = excluded.vehicle_count,
          confirmed_tonnage = excluded.confirmed_tonnage,
          loading_method = excluded.loading_method,
          is_urgent_exception = excluded.is_urgent_exception,
          urgent_approver = excluded.urgent_approver,
          notes = excluded.notes,
          updated_at = excluded.updated_at
      `);

      parsedRecords.forEach(({ id, data: d }, idx) => {
        upsertDispatchStmt.run(
          id,
          idx + 1,
          d.dispatchStatus,
          d.requestDate,
          d.loadingDate,
          d.loadingTime,
          d.unloadingDate,
          d.unloadingTime,
          d.requester,
          d.contact,
          d.itemCategory,
          d.itemName,
          d.pltCount,
          d.jigSpec,
          d.jigQty,
          d.totalWeightKg,
          d.origin,
          d.originAddress,
          d.originManager,
          d.originPhone,
          d.waypoints,
          d.waypointsAddress,
          d.waypointsPhone,
          d.waypointsManager,
          d.destination,
          d.destinationAddress,
          d.destinationPhone,
          d.destinationManager,
          d.requestedTonnage,
          d.requestedBodyType,
          d.vehicleCount,
          d.confirmedTonnage,
          d.loadingMethod,
          d.isUrgentException ? 1 : 0,
          d.urgentApprover,
          d.notes,
          nextSort,
          now,
          now
        );
        nextSort += 1;
      });

      const upsertSetting = db.prepare(
        'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)'
      );
      upsertSetting.run('seeded_dispatches', '1', now);

      if (rawPresets) {
        const currentPresets = getPresets();
        if (Array.isArray(rawPresets.requesters)) {
          const nextRequesters = sanitizePresetList(rawPresets.requesters, currentPresets.requesters);
          upsertSetting.run('requester_presets', JSON.stringify(nextRequesters), now);
        }

        const siteManagerInput = Array.isArray(rawPresets.originManagers)
          ? rawPresets.originManagers
          : Array.isArray(rawPresets.waypointManagers)
            ? rawPresets.waypointManagers
            : Array.isArray(rawPresets.destinationManagers)
              ? rawPresets.destinationManagers
              : undefined;

        if (siteManagerInput !== undefined) {
          const nextSiteManagers = sanitizePresetList(
            siteManagerInput,
            currentPresets.originManagers
          );
          const serializedSiteManagers = JSON.stringify(nextSiteManagers);
          upsertSetting.run('origin_manager_presets', serializedSiteManagers, now);
          upsertSetting.run('waypoint_manager_presets', serializedSiteManagers, now);
          upsertSetting.run('destination_manager_presets', serializedSiteManagers, now);
        }
        if (Array.isArray(rawPresets.locations)) {
          upsertSetting.run(
            'location_presets',
            JSON.stringify(sanitizePresetList(rawPresets.locations, currentPresets.locations)),
            now
          );
        }
        if (Array.isArray(rawPresets.categories)) {
          upsertSetting.run(
            'category_presets',
            JSON.stringify(sanitizePresetList(rawPresets.categories, currentPresets.categories)),
            now
          );
        }
        if (Array.isArray(rawPresets.tonnages)) {
          upsertSetting.run(
            'tonnage_presets',
            JSON.stringify(sanitizePresetList(rawPresets.tonnages, currentPresets.tonnages)),
            now
          );
        }
        if (Array.isArray(rawPresets.bodyTypes)) {
          upsertSetting.run(
            'body_type_presets',
            JSON.stringify(sanitizePresetList(rawPresets.bodyTypes, currentPresets.bodyTypes)),
            now
          );
        }
        if (typeof rawPresets.notesLabel === 'string') {
          upsertSetting.run(
            'notes_label',
            readStr(rawPresets.notesLabel, DEFAULT_NOTES_LABEL, 80) || DEFAULT_NOTES_LABEL,
            now
          );
        }
        if (typeof rawPresets.itemNameLabel === 'string') {
          upsertSetting.run(
            'item_name_label',
            readStr(rawPresets.itemNameLabel, DEFAULT_ITEM_NAME_LABEL, 80) || DEFAULT_ITEM_NAME_LABEL,
            now
          );
        }
      }

      markUserModifiedInTx(now);
      return {
        entries: syncRenumberedDispatchesInTx(),
        updatedPresets: getPresets(),
      };
    });

    checkpointDb();
    broadcastDispatches(entries);
    broadcastPresets(updatedPresets);
    res.json({
      ok: true,
      count: parsedRecords.length,
      entries,
      presets: updatedPresets,
    });
  });

  // Unknown /api routes return JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: '요청한 API 경로를 찾을 수 없습니다.' });
  });

  // Frontend middleware / static serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
