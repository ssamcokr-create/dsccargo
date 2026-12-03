import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  GitMerge,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_BODY_TYPES,
  DEFAULT_CATEGORIES,
  DEFAULT_ITEM_NAME_LABEL,
  DEFAULT_NOTES_LABEL,
  DEFAULT_REQUESTERS,
  KAKAO_BLANK_TEMPLATE,
  KNOWN_LOCATIONS,
  TONNAGE_ORDER,
} from '../data/standards';
import {
  BodyType,
  DispatchEntry,
  LoadingMethod,
  TonnageClass,
} from '../types/dispatch';
import {
  detectRouteOverlaps,
  formatShortTonnage,
  generateKakaoRequestText,
  parseKakaoRequestText,
  validateDispatchRequest,
} from '../utils/dispatchEngine';
import { CargoBedVisualizer } from './CargoBedVisualizer';

export interface PresetPatchPayload {
  requesters?: string[];
  originManagers?: string[];
  waypointManagers?: string[];
  destinationManagers?: string[];
  locations?: string[];
  categories?: string[];
  tonnages?: string[];
  bodyTypes?: string[];
  notesLabel?: string;
  itemNameLabel?: string;
}

interface DispatchRequestModalProps {
  isOpen: boolean;
  editingEntry: DispatchEntry | null;
  existingEntries: DispatchEntry[];
  requesterPresets: string[];
  originManagerPresets: string[];
  waypointManagerPresets: string[];
  destinationManagerPresets: string[];
  locationPresets: string[];
  categoryPresets: string[];
  tonnagePresets: string[];
  bodyTypePresets: string[];
  notesLabel: string;
  itemNameLabel: string;
  onUpdatePresets: (patch: PresetPatchPayload) => Promise<void>;
  onClose: () => void;
  onSave: (data: Omit<DispatchEntry, 'id' | 'no'>, existingId?: string) => Promise<boolean>;
}

const LOADING_METHOD_PRESETS: LoadingMethod[] = ['지게차', '호이스트', '크레인', '수작업'];

const HOURLY_TIME_OPTIONS: Array<{ value: string; label: string }> = Array.from(
  { length: 24 },
  (_, hour) => {
    const period = hour < 12 ? '오전' : '오후';
    const hour12 = hour === 0 ? 0 : hour <= 12 ? hour : hour - 12;
    const value = `${period} ${String(hour12).padStart(2, '0')}시`;
    const label = `${value} (${String(hour).padStart(2, '0')}:00)`;
    return { value, label };
  }
);
const HOURLY_TIME_VALUES = HOURLY_TIME_OPTIONS.map((o) => o.value);

const getTodayIso = () => new Date().toISOString().slice(0, 10);
const getTomorrowIso = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

interface WaypointItem {
  value: string;
  isCustom: boolean;
  address: string;
  phone: string;
  manager: string;
  isCustomManager: boolean;
}

const parseWaypointsList = (
  raw: string,
  knownLocations: string[],
  knownManagers: string[],
  rawAddress = '',
  rawPhone = '',
  rawManager = ''
): WaypointItem[] => {
  if (!raw || raw.trim() === '-' || /^(없음|생략)$/i.test(raw.trim())) {
    return [];
  }
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && part !== '-');
  const addrParts = rawAddress ? rawAddress.split(' | ') : [];
  const phoneParts = rawPhone ? rawPhone.split(' | ') : [];
  const mgrParts = rawManager ? rawManager.split(' | ') : [];
  return parts.map((part, idx) => {
    const mgr = (mgrParts[idx] || '').trim();
    return {
      value: part,
      isCustom: !knownLocations.includes(part),
      address: (addrParts[idx] || '').trim(),
      phone: (phoneParts[idx] || '').trim(),
      manager: mgr,
      isCustomManager: Boolean(mgr) && !knownManagers.includes(mgr),
    };
  });
};

export const DispatchRequestModal: React.FC<DispatchRequestModalProps> = ({
  isOpen,
  editingEntry,
  existingEntries,
  requesterPresets,
  originManagerPresets,
  waypointManagerPresets,
  destinationManagerPresets,
  locationPresets,
  categoryPresets,
  tonnagePresets,
  bodyTypePresets,
  notesLabel,
  itemNameLabel,
  onUpdatePresets,
  onClose,
  onSave,
}) => {
  const effectiveRequesters = requesterPresets.length > 0 ? requesterPresets : DEFAULT_REQUESTERS;
  const effectiveOriginManagers = effectiveRequesters;
  const effectiveWaypointManagers = effectiveRequesters;
  const effectiveDestManagers = effectiveRequesters;
  const effectiveLocations = locationPresets.length > 0 ? locationPresets : KNOWN_LOCATIONS;
  const effectiveCategories = categoryPresets.length > 0 ? categoryPresets : DEFAULT_CATEGORIES;
  const effectiveTonnages = tonnagePresets.length > 0 ? tonnagePresets : TONNAGE_ORDER;
  const effectiveBodyTypes = bodyTypePresets.length > 0 ? bodyTypePresets : DEFAULT_BODY_TYPES;
  const effectiveNotesLabel = notesLabel.trim() || DEFAULT_NOTES_LABEL;
  const effectiveItemNameLabel = itemNameLabel.trim() || DEFAULT_ITEM_NAME_LABEL;

  const [activeTab, setActiveTab] = useState<'form' | 'kakao_paste'>('form');
  const [kakaoRawText, setKakaoRawText] = useState('');
  const [parseFeedback, setParseFeedback] = useState<string | null>(null);
  const [copiedKakao, setCopiedKakao] = useState(false);

  const [requestDate, setRequestDate] = useState(getTodayIso());
  const [loadingDate, setLoadingDate] = useState(getTomorrowIso());
  const [loadingTime, setLoadingTime] = useState('오전 09시');
  const [isCustomLoadingTime, setIsCustomLoadingTime] = useState<boolean>(false);
  const [unloadingDate, setUnloadingDate] = useState(getTomorrowIso());
  const [unloadingTime, setUnloadingTime] = useState('오후 02시');
  const [isCustomUnloadingTime, setIsCustomUnloadingTime] = useState<boolean>(false);
  const [requester, setRequester] = useState('');
  const [isCustomRequester, setIsCustomRequester] = useState<boolean>(false);
  const [itemCategory, setItemCategory] = useState<string>('부품');
  const [isCustomCategory, setIsCustomCategory] = useState<boolean>(false);
  const [itemName, setItemName] = useState('');
  const [pltCount, setPltCount] = useState<number>(2);
  const [hasJig, setHasJig] = useState<boolean>(false);
  const [jigLength, setJigLength] = useState<number>(1800);
  const [jigWidth, setJigWidth] = useState<number>(1200);
  const [jigHeight, setJigHeight] = useState<number>(1500);
  const [jigQty, setJigQty] = useState<number>(1);
  const [totalWeightKg, setTotalWeightKg] = useState<number>(0);
  const [origin, setOrigin] = useState('다올이엔지');
  const [originAddress, setOriginAddress] = useState('');
  const [originPhone, setOriginPhone] = useState('');
  const [originManager, setOriginManager] = useState('');
  const [isCustomOriginManager, setIsCustomOriginManager] = useState<boolean>(false);
  const [isCustomOrigin, setIsCustomOrigin] = useState<boolean>(false);
  const [waypointItems, setWaypointItems] = useState<WaypointItem[]>([]);
  const [emptyWaypointAddress, setEmptyWaypointAddress] = useState('');
  const [emptyWaypointPhone, setEmptyWaypointPhone] = useState('');
  const [emptyWaypointManager, setEmptyWaypointManager] = useState('');
  const [isCustomEmptyWaypointManager, setIsCustomEmptyWaypointManager] = useState<boolean>(false);
  const [destination, setDestination] = useState('NKS');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [destinationPhone, setDestinationPhone] = useState('');
  const [destinationManager, setDestinationManager] = useState('');
  const [isCustomDestManager, setIsCustomDestManager] = useState<boolean>(false);
  const [isCustomDestination, setIsCustomDestination] = useState<boolean>(false);
  const [requestedTonnage, setRequestedTonnage] = useState<string>('1톤');
  const [isCustomTonnage, setIsCustomTonnage] = useState<boolean>(false);
  const [vehicleCount, setVehicleCount] = useState<number>(1);
  const [requestedBodyType, setRequestedBodyType] = useState<string>('카고');
  const [isCustomBodyType, setIsCustomBodyType] = useState<boolean>(false);
  const [confirmedTonnage, setConfirmedTonnage] = useState<string>('검증대기');
  const [loadingMethod, setLoadingMethod] = useState<string>('지게차');
  const [isCustomLoadingMethod, setIsCustomLoadingMethod] = useState<boolean>(false);
  const [isUrgentException, setIsUrgentException] = useState(false);
  const [urgentApprover, setUrgentApprover] = useState('');
  const [notes, setNotes] = useState('');

  // Preset manager UI states
  const [showRequesterManager, setShowRequesterManager] = useState(false);
  const [newRequesterInput, setNewRequesterInput] = useState('');
  const [editingReqIdx, setEditingReqIdx] = useState<number | null>(null);
  const [editingReqValue, setEditingReqValue] = useState('');

  const [showOriginMgrPanel, setShowOriginMgrPanel] = useState(false);
  const [newOriginMgrInput, setNewOriginMgrInput] = useState('');
  const [editingOriginMgrIdx, setEditingOriginMgrIdx] = useState<number | null>(null);
  const [editingOriginMgrValue, setEditingOriginMgrValue] = useState('');

  const [showWaypointMgrPanel, setShowWaypointMgrPanel] = useState(false);
  const [newWpMgrInput, setNewWpMgrInput] = useState('');
  const [editingWpMgrIdx, setEditingWpMgrIdx] = useState<number | null>(null);
  const [editingWpMgrValue, setEditingWpMgrValue] = useState('');

  const [showDestMgrPanel, setShowDestMgrPanel] = useState(false);
  const [newDestMgrInput, setNewDestMgrInput] = useState('');
  const [editingDestMgrIdx, setEditingDestMgrIdx] = useState<number | null>(null);
  const [editingDestMgrValue, setEditingDestMgrValue] = useState('');

  const [showLocationManager, setShowLocationManager] = useState(false);
  const [newLocationInput, setNewLocationInput] = useState('');
  const [editingLocIdx, setEditingLocIdx] = useState<number | null>(null);
  const [editingLocValue, setEditingLocValue] = useState('');

  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [editingCatIdx, setEditingCatIdx] = useState<number | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');

  const [showTonnageManager, setShowTonnageManager] = useState(false);
  const [newTonnageInput, setNewTonnageInput] = useState('');
  const [editingTonIdx, setEditingTonIdx] = useState<number | null>(null);
  const [editingTonValue, setEditingTonValue] = useState('');

  const [showBodyTypeManager, setShowBodyTypeManager] = useState(false);
  const [newBodyTypeInput, setNewBodyTypeInput] = useState('');
  const [editingBodyIdx, setEditingBodyIdx] = useState<number | null>(null);
  const [editingBodyValue, setEditingBodyValue] = useState('');

  const [isEditingNotesLabel, setIsEditingNotesLabel] = useState(false);
  const [notesLabelDraft, setNotesLabelDraft] = useState(effectiveNotesLabel);
  const [isEditingItemNameLabel, setIsEditingItemNameLabel] = useState(false);
  const [itemNameLabelDraft, setItemNameLabelDraft] = useState(effectiveItemNameLabel);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setIsSaving(false);
    setActiveTab('form');
    setParseFeedback(null);
    setCopiedKakao(false);
    setShowRequesterManager(false);
    setShowOriginMgrPanel(false);
    setShowWaypointMgrPanel(false);
    setShowDestMgrPanel(false);
    setShowLocationManager(false);
    setShowCategoryManager(false);
    setShowTonnageManager(false);
    setShowBodyTypeManager(false);
    setEditingReqIdx(null);
    setEditingOriginMgrIdx(null);
    setEditingWpMgrIdx(null);
    setEditingDestMgrIdx(null);
    setEditingLocIdx(null);
    setEditingCatIdx(null);
    setEditingTonIdx(null);
    setEditingBodyIdx(null);
    setNewRequesterInput('');
    setNewOriginMgrInput('');
    setEditingOriginMgrValue('');
    setNewWpMgrInput('');
    setNewDestMgrInput('');
    setNewLocationInput('');
    setNewCategoryInput('');
    setNewTonnageInput('');
    setNewBodyTypeInput('');
    setIsEditingNotesLabel(false);
    setNotesLabelDraft(effectiveNotesLabel);
    setIsEditingItemNameLabel(false);
    setItemNameLabelDraft(effectiveItemNameLabel);

    if (editingEntry) {
      const initLoadTime = editingEntry.loadingTime || '오전 09시';
      const initUnloadTime = editingEntry.unloadingTime || '오후 02시';
      setRequestDate(editingEntry.requestDate);
      setLoadingDate(editingEntry.loadingDate);
      setLoadingTime(initLoadTime);
      setIsCustomLoadingTime(!HOURLY_TIME_VALUES.includes(initLoadTime));
      setUnloadingDate(editingEntry.unloadingDate || editingEntry.loadingDate);
      setUnloadingTime(initUnloadTime);
      setIsCustomUnloadingTime(!HOURLY_TIME_VALUES.includes(initUnloadTime));
      setRequester(editingEntry.requester);
      setIsCustomRequester(
        Boolean(editingEntry.requester) && !effectiveRequesters.includes(editingEntry.requester)
      );
      setItemCategory(editingEntry.itemCategory);
      setIsCustomCategory(!effectiveCategories.includes(editingEntry.itemCategory));
      setItemName(editingEntry.itemName);
      setPltCount(editingEntry.pltCount);

      const dims = editingEntry.jigSpec !== '-' ? editingEntry.jigSpec.match(/\d+/g) : null;
      if (dims && dims.length >= 2) {
        setHasJig(true);
        setJigLength(Number(dims[0]));
        setJigWidth(Number(dims[1]));
        setJigHeight(dims[2] ? Number(dims[2]) : 1500);
        setJigQty(editingEntry.jigQty || 1);
      } else {
        setHasJig(false);
      }

      setTotalWeightKg(editingEntry.totalWeightKg ?? 0);
      setOrigin(editingEntry.origin);
      setOriginAddress(editingEntry.originAddress || '');
      setOriginPhone(editingEntry.originPhone || '');
      const initOriginMgr = editingEntry.originManager || '';
      setOriginManager(initOriginMgr);
      setIsCustomOriginManager(
        Boolean(initOriginMgr) && !effectiveOriginManagers.includes(initOriginMgr)
      );
      setIsCustomOrigin(
        Boolean(editingEntry.origin) && !effectiveLocations.includes(editingEntry.origin)
      );
      const parsedWps = parseWaypointsList(
        editingEntry.waypoints,
        effectiveLocations,
        effectiveWaypointManagers,
        editingEntry.waypointsAddress || '',
        editingEntry.waypointsPhone || '',
        editingEntry.waypointsManager || ''
      );
      setWaypointItems(parsedWps);
      const emptyWpMgr = parsedWps.length === 0 ? editingEntry.waypointsManager || '' : '';
      setEmptyWaypointAddress(parsedWps.length === 0 ? editingEntry.waypointsAddress || '' : '');
      setEmptyWaypointPhone(parsedWps.length === 0 ? editingEntry.waypointsPhone || '' : '');
      setEmptyWaypointManager(emptyWpMgr);
      setIsCustomEmptyWaypointManager(
        Boolean(emptyWpMgr) && !effectiveWaypointManagers.includes(emptyWpMgr)
      );
      setDestination(editingEntry.destination);
      setDestinationAddress(editingEntry.destinationAddress || '');
      setDestinationPhone(editingEntry.destinationPhone || '');
      const initDestMgr = editingEntry.destinationManager || '';
      setDestinationManager(initDestMgr);
      setIsCustomDestManager(
        Boolean(initDestMgr) && !effectiveDestManagers.includes(initDestMgr)
      );
      setIsCustomDestination(
        Boolean(editingEntry.destination) && !effectiveLocations.includes(editingEntry.destination)
      );
      setRequestedTonnage(editingEntry.requestedTonnage);
      setIsCustomTonnage(!effectiveTonnages.includes(editingEntry.requestedTonnage));
      setVehicleCount(editingEntry.vehicleCount ?? 1);
      setRequestedBodyType(editingEntry.requestedBodyType);
      setIsCustomBodyType(!effectiveBodyTypes.includes(editingEntry.requestedBodyType));
      setConfirmedTonnage(editingEntry.confirmedTonnage);
      setLoadingMethod(editingEntry.loadingMethod);
      setIsCustomLoadingMethod(!LOADING_METHOD_PRESETS.includes(editingEntry.loadingMethod as LoadingMethod));
      setIsUrgentException(Boolean(editingEntry.isUrgentException));
      setUrgentApprover(editingEntry.urgentApprover || '');
      setNotes(editingEntry.notes);
    } else {
      const defaultOrigin = effectiveLocations[0] || '';
      const defaultDest = effectiveLocations.includes('NKS')
        ? 'NKS'
        : effectiveLocations[1] || effectiveLocations[0] || '';
      const defaultCat = effectiveCategories[0] || '부품';
      const defaultTon = effectiveTonnages[0] || '1톤';
      const defaultBody = effectiveBodyTypes[0] || '카고';
      setRequestDate(getTodayIso());
      setLoadingDate(getTomorrowIso());
      setLoadingTime('오전 09시');
      setIsCustomLoadingTime(false);
      setUnloadingDate(getTomorrowIso());
      setUnloadingTime('오후 02시');
      setIsCustomUnloadingTime(false);
      setRequester(effectiveRequesters[0] || '');
      setIsCustomRequester(false);
      setItemCategory(defaultCat);
      setIsCustomCategory(false);
      setItemName('');
      setPltCount(2);
      setHasJig(false);
      setJigLength(1800);
      setJigWidth(1200);
      setJigHeight(1500);
      setJigQty(1);
      setTotalWeightKg(0);
      setOrigin(defaultOrigin);
      setOriginAddress('');
      setOriginPhone('');
      setOriginManager('');
      setIsCustomOriginManager(false);
      setIsCustomOrigin(!defaultOrigin);
      setWaypointItems([]);
      setEmptyWaypointAddress('');
      setEmptyWaypointPhone('');
      setEmptyWaypointManager('');
      setIsCustomEmptyWaypointManager(false);
      setDestination(defaultDest);
      setDestinationAddress('');
      setDestinationPhone('');
      setDestinationManager('');
      setIsCustomDestManager(false);
      setIsCustomDestination(!defaultDest);
      setRequestedTonnage(defaultTon);
      setIsCustomTonnage(false);
      setVehicleCount(1);
      setRequestedBodyType(defaultBody);
      setIsCustomBodyType(false);
      setConfirmedTonnage('검증대기');
      setLoadingMethod('지게차');
      setIsCustomLoadingMethod(false);
      setIsUrgentException(false);
      setUrgentApprover('');
      setNotes('');
    }
  }, [isOpen, editingEntry]);

  const waypoints = useMemo(() => {
    const joined = waypointItems
      .map((item) => item.value.trim())
      .filter((val) => val && val !== '-')
      .join(', ');
    return joined || '-';
  }, [waypointItems]);

  const waypointsAddress = useMemo(() => {
    if (waypointItems.length === 0) return emptyWaypointAddress.trim();
    if (!waypointItems.some((item) => item.address.trim())) return '';
    return waypointItems.map((item) => item.address.trim()).join(' | ');
  }, [waypointItems, emptyWaypointAddress]);

  const waypointsPhone = useMemo(() => {
    if (waypointItems.length === 0) return emptyWaypointPhone.trim();
    if (!waypointItems.some((item) => item.phone.trim())) return '';
    return waypointItems.map((item) => item.phone.trim()).join(' | ');
  }, [waypointItems, emptyWaypointPhone]);

  const waypointsManager = useMemo(() => {
    if (waypointItems.length === 0) return emptyWaypointManager.trim();
    if (!waypointItems.some((item) => item.manager.trim())) return '';
    return waypointItems.map((item) => item.manager.trim()).join(' | ');
  }, [waypointItems, emptyWaypointManager]);

  const jigSpecString = hasJig ? `${jigLength}×${jigWidth}×${jigHeight}` : '-';

  const { recommendation, issues } = useMemo(
    () =>
      validateDispatchRequest({
        pltCount,
        jigSpec: jigSpecString,
        jigQty: hasJig ? jigQty : 0,
        totalWeightKg,
        requestedTonnage,
        requestedBodyType,
        loadingMethod,
        loadingDate,
        requestDate,
        isUrgentException,
      }),
    [
      pltCount,
      jigSpecString,
      hasJig,
      jigQty,
      totalWeightKg,
      requestedTonnage,
      requestedBodyType,
      loadingMethod,
      loadingDate,
      requestDate,
      isUrgentException,
    ]
  );

  // Live ±1 day overlap preview against existing ledger entries
  const previewOverlaps = useMemo(() => {
    if (!origin.trim() || !destination.trim() || !loadingDate) return [];
    const tempId = editingEntry?.id || '__draft__';
    const draft: DispatchEntry = {
      id: tempId,
      no: editingEntry?.no || 999,
      requestDate,
      loadingDate,
      requester: requester || '신규 요청자',
      itemCategory,
      itemName: itemName || '신규 품목',
      pltCount,
      jigSpec: jigSpecString,
      jigQty: hasJig ? jigQty : 0,
      totalWeightKg,
      origin,
      waypoints,
      destination,
      requestedTonnage,
      requestedBodyType,
      confirmedTonnage,
      loadingMethod,
      notes,
    };
    const pool = editingEntry
      ? existingEntries.map((e) => (e.id === editingEntry.id ? draft : e))
      : [...existingEntries, draft];
    const map = detectRouteOverlaps(pool);
    return map[tempId]?.candidates || [];
  }, [
    editingEntry,
    existingEntries,
    requestDate,
    loadingDate,
    requester,
    itemCategory,
    itemName,
    pltCount,
    jigSpecString,
    hasJig,
    jigQty,
    totalWeightKg,
    origin,
    waypoints,
    destination,
    requestedTonnage,
    requestedBodyType,
    confirmedTonnage,
    loadingMethod,
    notes,
  ]);

  if (!isOpen) return null;

  const handleApplyKakaoParse = () => {
    if (!kakaoRawText.trim()) {
      setParseFeedback('붙여넣을 카카오톡 양식 텍스트를 입력해 주세요.');
      return;
    }
    const parsed = parseKakaoRequestText(kakaoRawText);
    if (parsed.requester) {
      setRequester(parsed.requester);
      setIsCustomRequester(!effectiveRequesters.includes(parsed.requester));
    }
    if (parsed.loadingDate) setLoadingDate(parsed.loadingDate);
    if (parsed.loadingTime) {
      setLoadingTime(parsed.loadingTime);
      setIsCustomLoadingTime(!HOURLY_TIME_VALUES.includes(parsed.loadingTime));
    }
    if (parsed.unloadingDate) setUnloadingDate(parsed.unloadingDate);
    if (parsed.unloadingTime) {
      setUnloadingTime(parsed.unloadingTime);
      setIsCustomUnloadingTime(!HOURLY_TIME_VALUES.includes(parsed.unloadingTime));
    }
    if (parsed.origin) {
      setOrigin(parsed.origin);
      setIsCustomOrigin(!effectiveLocations.includes(parsed.origin));
    }
    if (parsed.originAddress) setOriginAddress(parsed.originAddress);
    if (parsed.originPhone) setOriginPhone(parsed.originPhone);
    if (parsed.originManager) {
      setOriginManager(parsed.originManager);
      setIsCustomOriginManager(!effectiveOriginManagers.includes(parsed.originManager));
    }
    if (parsed.waypoints) {
      const parsedWps = parseWaypointsList(
        parsed.waypoints,
        effectiveLocations,
        effectiveWaypointManagers,
        parsed.waypointsAddress || '',
        parsed.waypointsPhone || '',
        parsed.waypointsManager || ''
      );
      setWaypointItems(parsedWps);
      setEmptyWaypointAddress(parsedWps.length === 0 ? parsed.waypointsAddress || '' : '');
      setEmptyWaypointPhone(parsedWps.length === 0 ? parsed.waypointsPhone || '' : '');
      const emptyMgr = parsedWps.length === 0 ? parsed.waypointsManager || '' : '';
      setEmptyWaypointManager(emptyMgr);
      setIsCustomEmptyWaypointManager(
        Boolean(emptyMgr) && !effectiveWaypointManagers.includes(emptyMgr)
      );
    }
    if (parsed.destination) {
      setDestination(parsed.destination);
      setIsCustomDestination(!effectiveLocations.includes(parsed.destination));
    }
    if (parsed.destinationAddress) setDestinationAddress(parsed.destinationAddress);
    if (parsed.destinationPhone) setDestinationPhone(parsed.destinationPhone);
    if (parsed.itemCategory) {
      setItemCategory(parsed.itemCategory);
      setIsCustomCategory(!effectiveCategories.includes(parsed.itemCategory));
    }
    if (parsed.itemName) setItemName(parsed.itemName);
    if (typeof parsed.pltCount === 'number') setPltCount(parsed.pltCount);
    if (parsed.jigSpec && parsed.jigSpec !== '-') {
      const dims = parsed.jigSpec.match(/\d+/g);
      if (dims && dims.length >= 2) {
        setHasJig(true);
        setJigLength(Number(dims[0]));
        setJigWidth(Number(dims[1]));
        setJigHeight(dims[2] ? Number(dims[2]) : 1500);
        setJigQty(parsed.jigQty || 1);
      }
    } else {
      setHasJig(false);
    }
    if (typeof parsed.totalWeightKg === 'number' && parsed.totalWeightKg > 0) {
      setTotalWeightKg(parsed.totalWeightKg);
    }
    if (parsed.requestedTonnage) {
      setRequestedTonnage(parsed.requestedTonnage);
      setIsCustomTonnage(!effectiveTonnages.includes(parsed.requestedTonnage));
    }
    if (parsed.requestedBodyType) {
      setRequestedBodyType(parsed.requestedBodyType);
      setIsCustomBodyType(!effectiveBodyTypes.includes(parsed.requestedBodyType));
    }
    if (parsed.loadingMethod) {
      setLoadingMethod(parsed.loadingMethod);
      setIsCustomLoadingMethod(!LOADING_METHOD_PRESETS.includes(parsed.loadingMethod as LoadingMethod));
    }
    if (parsed.notes) setNotes(parsed.notes);

    setParseFeedback('카카오톡 양식 항목이 입력 폼에 자동 반영되었습니다. 적재 검증 결과를 확인해 주세요.');
    setActiveTab('form');
  };

  const handleCopyKakaoOutput = async () => {
    const text = generateKakaoRequestText({
      requester,
      contact: '',
      loadingDate,
      loadingTime,
      unloadingDate,
      unloadingTime,
      origin,
      originAddress,
      originManager,
      originPhone,
      waypoints,
      waypointsAddress,
      waypointsPhone,
      waypointsManager,
      destination,
      destinationAddress,
      destinationPhone,
      destinationManager,
      itemName,
      pltCount,
      jigSpec: jigSpecString,
      jigQty: hasJig ? jigQty : 0,
      totalWeightKg,
      requestedTonnage,
      requestedBodyType,
      vehicleCount,
      loadingMethod,
      notes,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKakao(true);
      setTimeout(() => setCopiedKakao(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  // --- Preset Management Handlers ---
  const syncEditedPersonPreset = (oldVal: string, trimmed: string) => {
    if (requester === oldVal) {
      setRequester(trimmed);
      setIsCustomRequester(false);
    }
    if (originManager === oldVal) {
      setOriginManager(trimmed);
      setIsCustomOriginManager(false);
    }
    if (emptyWaypointManager === oldVal) {
      setEmptyWaypointManager(trimmed);
      setIsCustomEmptyWaypointManager(false);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.manager === oldVal ? { ...item, manager: trimmed, isCustomManager: false } : item
      )
    );
    if (destinationManager === oldVal) {
      setDestinationManager(trimmed);
      setIsCustomDestManager(false);
    }
  };

  const syncDeletedPersonPreset = (target: string, next: string[]) => {
    if (requester === target) {
      setRequester(next[0] || '');
      setIsCustomRequester(next.length === 0);
    }
    if (originManager === target) {
      setIsCustomOriginManager(true);
    }
    if (emptyWaypointManager === target) {
      setIsCustomEmptyWaypointManager(true);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.manager === target ? { ...item, isCustomManager: true } : item
      )
    );
    if (destinationManager === target) {
      setIsCustomDestManager(true);
    }
  };

  const handleAddRequesterPreset = async () => {
    const trimmed = newRequesterInput.trim();
    if (!trimmed || effectiveRequesters.includes(trimmed)) return;
    const next = [...effectiveRequesters, trimmed];
    await onUpdatePresets({ requesters: next });
    setRequester(trimmed);
    setIsCustomRequester(false);
    setNewRequesterInput('');
  };

  const handleSaveEditedRequesterPreset = async (idx: number) => {
    const trimmed = editingReqValue.trim();
    const oldVal = effectiveRequesters[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveRequesters
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ requesters: next });
    syncEditedPersonPreset(oldVal, trimmed);
    setEditingReqIdx(null);
    setEditingReqValue('');
  };

  const handleDeleteRequesterPreset = async (idx: number) => {
    const target = effectiveRequesters[idx];
    const next = effectiveRequesters.filter((_, i) => i !== idx);
    await onUpdatePresets({ requesters: next });
    syncDeletedPersonPreset(target, next);
    if (editingReqIdx === idx) {
      setEditingReqIdx(null);
      setEditingReqValue('');
    }
  };

  const handleAddOriginManagerPreset = async () => {
    const trimmed = newOriginMgrInput.trim();
    if (!trimmed || effectiveOriginManagers.includes(trimmed)) return;
    const next = [...effectiveOriginManagers, trimmed];
    await onUpdatePresets({ requesters: next });
    setOriginManager(trimmed);
    setIsCustomOriginManager(false);
    setNewOriginMgrInput('');
  };

  const handleSaveEditedOriginManagerPreset = async (idx: number) => {
    const trimmed = editingOriginMgrValue.trim();
    const oldVal = effectiveOriginManagers[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveOriginManagers
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ requesters: next });
    syncEditedPersonPreset(oldVal, trimmed);
    setEditingOriginMgrIdx(null);
    setEditingOriginMgrValue('');
  };

  const handleDeleteOriginManagerPreset = async (idx: number) => {
    const target = effectiveOriginManagers[idx];
    const next = effectiveOriginManagers.filter((_, i) => i !== idx);
    await onUpdatePresets({ requesters: next });
    syncDeletedPersonPreset(target, next);
    if (editingOriginMgrIdx === idx) {
      setEditingOriginMgrIdx(null);
      setEditingOriginMgrValue('');
    }
  };

  const handleAddWaypointManagerPreset = async () => {
    const trimmed = newWpMgrInput.trim();
    if (!trimmed || effectiveWaypointManagers.includes(trimmed)) return;
    const next = [...effectiveWaypointManagers, trimmed];
    await onUpdatePresets({ requesters: next });
    setNewWpMgrInput('');
  };

  const handleSaveEditedWaypointManagerPreset = async (idx: number) => {
    const trimmed = editingWpMgrValue.trim();
    const oldVal = effectiveWaypointManagers[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveWaypointManagers
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ requesters: next });
    syncEditedPersonPreset(oldVal, trimmed);
    setEditingWpMgrIdx(null);
    setEditingWpMgrValue('');
  };

  const handleDeleteWaypointManagerPreset = async (idx: number) => {
    const target = effectiveWaypointManagers[idx];
    const next = effectiveWaypointManagers.filter((_, i) => i !== idx);
    await onUpdatePresets({ requesters: next });
    syncDeletedPersonPreset(target, next);
    if (editingWpMgrIdx === idx) {
      setEditingWpMgrIdx(null);
      setEditingWpMgrValue('');
    }
  };

  const handleAddDestManagerPreset = async () => {
    const trimmed = newDestMgrInput.trim();
    if (!trimmed || effectiveDestManagers.includes(trimmed)) return;
    const next = [...effectiveDestManagers, trimmed];
    await onUpdatePresets({ requesters: next });
    setDestinationManager(trimmed);
    setIsCustomDestManager(false);
    setNewDestMgrInput('');
  };

  const handleSaveEditedDestManagerPreset = async (idx: number) => {
    const trimmed = editingDestMgrValue.trim();
    const oldVal = effectiveDestManagers[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveDestManagers
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ requesters: next });
    syncEditedPersonPreset(oldVal, trimmed);
    setEditingDestMgrIdx(null);
    setEditingDestMgrValue('');
  };

  const handleDeleteDestManagerPreset = async (idx: number) => {
    const target = effectiveDestManagers[idx];
    const next = effectiveDestManagers.filter((_, i) => i !== idx);
    await onUpdatePresets({ requesters: next });
    syncDeletedPersonPreset(target, next);
    if (editingDestMgrIdx === idx) {
      setEditingDestMgrIdx(null);
      setEditingDestMgrValue('');
    }
  };

  const handleAddLocationPreset = async () => {
    const trimmed = newLocationInput.trim();
    if (!trimmed || effectiveLocations.includes(trimmed)) return;
    const next = [...effectiveLocations, trimmed];
    await onUpdatePresets({ locations: next });
    setNewLocationInput('');
  };

  const handleSaveEditedLocationPreset = async (idx: number) => {
    const trimmed = editingLocValue.trim();
    const oldVal = effectiveLocations[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveLocations
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ locations: next });
    if (origin === oldVal) {
      setOrigin(trimmed);
      setIsCustomOrigin(false);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.value === oldVal ? { ...item, value: trimmed, isCustom: false } : item
      )
    );
    if (destination === oldVal) {
      setDestination(trimmed);
      setIsCustomDestination(false);
    }
    setEditingLocIdx(null);
    setEditingLocValue('');
  };

  const handleDeleteLocationPreset = async (idx: number) => {
    const target = effectiveLocations[idx];
    const next = effectiveLocations.filter((_, i) => i !== idx);
    await onUpdatePresets({ locations: next });
    if (origin === target) {
      setIsCustomOrigin(true);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.value === target ? { ...item, isCustom: true } : item
      )
    );
    if (destination === target) {
      setIsCustomDestination(true);
    }
    if (editingLocIdx === idx) {
      setEditingLocIdx(null);
      setEditingLocValue('');
    }
  };

  const handleAddCategoryPreset = async () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed || effectiveCategories.includes(trimmed)) return;
    const next = [...effectiveCategories, trimmed];
    await onUpdatePresets({ categories: next });
    setItemCategory(trimmed);
    setIsCustomCategory(false);
    setNewCategoryInput('');
  };

  const handleSaveEditedCategoryPreset = async (idx: number) => {
    const trimmed = editingCatValue.trim();
    const oldVal = effectiveCategories[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveCategories
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ categories: next });
    if (itemCategory === oldVal) {
      setItemCategory(trimmed);
      setIsCustomCategory(false);
    }
    setEditingCatIdx(null);
    setEditingCatValue('');
  };

  const handleDeleteCategoryPreset = async (idx: number) => {
    const target = effectiveCategories[idx];
    const next = effectiveCategories.filter((_, i) => i !== idx);
    await onUpdatePresets({ categories: next });
    if (itemCategory === target) {
      setItemCategory(next[0] || '');
      setIsCustomCategory(next.length === 0);
    }
    if (editingCatIdx === idx) {
      setEditingCatIdx(null);
      setEditingCatValue('');
    }
  };

  const handleAddTonnagePreset = async () => {
    const trimmed = newTonnageInput.trim();
    if (!trimmed || effectiveTonnages.includes(trimmed)) return;
    const next = [...effectiveTonnages, trimmed];
    await onUpdatePresets({ tonnages: next });
    setRequestedTonnage(trimmed);
    setIsCustomTonnage(false);
    setNewTonnageInput('');
  };

  const handleSaveEditedTonnagePreset = async (idx: number) => {
    const trimmed = editingTonValue.trim();
    const oldVal = effectiveTonnages[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveTonnages
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ tonnages: next });
    if (requestedTonnage === oldVal) {
      setRequestedTonnage(trimmed);
      setIsCustomTonnage(false);
    }
    setEditingTonIdx(null);
    setEditingTonValue('');
  };

  const handleDeleteTonnagePreset = async (idx: number) => {
    const target = effectiveTonnages[idx];
    const next = effectiveTonnages.filter((_, i) => i !== idx);
    await onUpdatePresets({ tonnages: next });
    if (requestedTonnage === target) {
      setRequestedTonnage(next[0] || '');
      setIsCustomTonnage(next.length === 0);
    }
    if (editingTonIdx === idx) {
      setEditingTonIdx(null);
      setEditingTonValue('');
    }
  };

  const handleAddBodyTypePreset = async () => {
    const trimmed = newBodyTypeInput.trim();
    if (!trimmed || effectiveBodyTypes.includes(trimmed)) return;
    const next = [...effectiveBodyTypes, trimmed];
    await onUpdatePresets({ bodyTypes: next });
    setRequestedBodyType(trimmed);
    setIsCustomBodyType(false);
    setNewBodyTypeInput('');
  };

  const handleSaveEditedBodyTypePreset = async (idx: number) => {
    const trimmed = editingBodyValue.trim();
    const oldVal = effectiveBodyTypes[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveBodyTypes
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({ bodyTypes: next });
    if (requestedBodyType === oldVal) {
      setRequestedBodyType(trimmed);
      setIsCustomBodyType(false);
    }
    setEditingBodyIdx(null);
    setEditingBodyValue('');
  };

  const handleDeleteBodyTypePreset = async (idx: number) => {
    const target = effectiveBodyTypes[idx];
    const next = effectiveBodyTypes.filter((_, i) => i !== idx);
    await onUpdatePresets({ bodyTypes: next });
    if (requestedBodyType === target) {
      setRequestedBodyType(next[0] || '');
      setIsCustomBodyType(next.length === 0);
    }
    if (editingBodyIdx === idx) {
      setEditingBodyIdx(null);
      setEditingBodyValue('');
    }
  };

  const handleSaveNotesLabel = async () => {
    const trimmed = notesLabelDraft.trim() || DEFAULT_NOTES_LABEL;
    await onUpdatePresets({ notesLabel: trimmed });
    setNotesLabelDraft(trimmed);
    setIsEditingNotesLabel(false);
  };

  const handleSaveItemNameLabel = async () => {
    const trimmed = itemNameLabelDraft.trim() || DEFAULT_ITEM_NAME_LABEL;
    await onUpdatePresets({ itemNameLabel: trimmed });
    setItemNameLabelDraft(trimmed);
    setIsEditingItemNameLabel(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const finalNotes =
      isUrgentException && urgentApprover
        ? `[긴급예외 승인: ${urgentApprover}] ${notes}`.trim()
        : notes.trim();

    setIsSaving(true);
    try {
      const ok = await onSave(
        {
          dispatchStatus: editingEntry?.dispatchStatus || '',
          requestDate,
          loadingDate,
          loadingTime,
          unloadingDate,
          unloadingTime,
          requester: requester.trim() || '미지정',
          contact: '',
          itemCategory: itemCategory.trim() || '기타',
          itemName: itemName.trim() || '품목 미입력',
          pltCount: Math.max(0, Number(pltCount) || 0),
          jigSpec: jigSpecString,
          jigQty: hasJig ? Math.max(1, Number(jigQty) || 1) : 0,
          totalWeightKg: Math.max(0, Number(totalWeightKg) || 0),
          origin: origin.trim() || '-',
          originAddress: originAddress.trim(),
          originManager: originManager.trim(),
          originPhone: originPhone.trim(),
          waypoints: waypoints.trim() || '-',
          waypointsAddress,
          waypointsPhone,
          waypointsManager,
          destination: destination.trim() || '-',
          destinationAddress: destinationAddress.trim(),
          destinationPhone: destinationPhone.trim(),
          destinationManager: destinationManager.trim(),
          requestedTonnage: requestedTonnage.trim() || '1톤',
          requestedBodyType: requestedBodyType.trim() || '카고',
          vehicleCount: Math.max(1, Number(vehicleCount) || 1),
          confirmedTonnage: confirmedTonnage.trim() || '검증대기',
          loadingMethod: loadingMethod.trim() || '지게차',
          isUrgentException,
          urgentApprover: urgentApprover.trim(),
          notes: finalNotes,
        },
        editingEntry?.id
      );
      if (ok) {
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {editingEntry ? `배차 내역 수정 · NO.${editingEntry.no}` : '신규 용차 배차 요청 및 표준 적재 검증'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              1100×1100 PLT 및 지그 치수 기반 권장톤수 자동 산출 · ±1일 동일 노선 중복 감지
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center justify-between px-6 py-2.5 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'form' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              배차 정보 입력 · 적재 검증
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('kakao_paste')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'kakao_paste'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              카카오톡 요청 양식 붙여넣기 (자동 입력)
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyKakaoOutput}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedKakao ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKakao ? '카톡 양식 복사됨' : '현재 입력값 카톡 양식 복사'}
          </button>
        </div>

        {/* Modal Body */}
        {activeTab === 'kakao_paste' ? (
          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed">
              카카오톡 <span className="font-semibold text-slate-900">[선행기술팀 배차요청방]</span>에 올라온 표준 양식 메시지를 그대로 복사해 아래에 붙여넣으면 요청자, 상차일, 출발·도착지, PLT 수량, 지그 규격, 중량, 요청톤수가 자동으로 파싱됩니다.
            </div>
            <textarea
              value={kakaoRawText}
              onChange={(e) => setKakaoRawText(e.target.value)}
              rows={12}
              placeholder={KAKAO_BLANK_TEMPLATE}
              className="w-full rounded-lg border border-slate-300 p-3.5 text-xs font-mono-tabular leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-800/20 focus:border-blue-800"
            />
            {parseFeedback && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                {parseFeedback}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setKakaoRawText(`[선행기술팀 배차 요청] (익일 배차 전일 15:00 마감)
1) 요청자 / 연락처 : 이찬호 매니저 / 010-1234-5678
2) 희망 상차일시 : 11월 29일 오전 09시
3) 희망 하차일시 : 11월 29일 오후 02시
4) 출발지 (업체명 / 주소 / 담당자·연락처) : 다올이엔지 / 화성시 / 김담당
5) 경유지 (있을 경우 기재, 없으면 생략) : 탑런몰드텍
6) 도착지 (업체명 / 주소 / 담당자·연락처) : NKS / 평택시 / 박담당
7) 품목 및 적재 물량 (필수 기재) : NQ6e 리벳팅 지그 및 샘플
  - 부품 (1100×1100 PLT) : 2 매 (총 중량 약 450 kg)
  - 지그·설비 (가로×세로×높이) : 1800×1200×1500 mm / 1 대 (총 중량 약 600 kg)
8) 차종 / 요청 톤수 : 윙바디 / 5톤 ※ 4 PLT 이하 5톤 요청 불가
9) 상·하차 방식 및 특이사항 : 지게차 / 우천 대비 윙 요청`)
                }
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md"
              >
                예시 텍스트 채우기
              </button>
              <button
                type="button"
                onClick={handleApplyKakaoParse}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-blue-900 text-white hover:bg-blue-800 transition-colors"
              >
                양식 자동 분석 및 입력 반영
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
            {parseFeedback && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                {parseFeedback}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Structured Form Fields */}
              <div className="lg:col-span-7 space-y-5">
                {/* Section 1: Schedule & Requester */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">요청일</label>
                      <input
                        type="date"
                        required
                        value={requestDate}
                        onChange={(e) => setRequestDate(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">상차예정일 *</label>
                      <input
                        type="date"
                        required
                        value={loadingDate}
                        onChange={(e) => setLoadingDate(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">희망 상차시간</label>
                      <select
                        value={isCustomLoadingTime ? '__CUSTOM__' : loadingTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomLoadingTime(true);
                            if (HOURLY_TIME_VALUES.includes(loadingTime)) {
                              setLoadingTime('');
                            }
                          } else {
                            setIsCustomLoadingTime(false);
                            setLoadingTime(val);
                          }
                        }}
                        className="w-full h-9 px-2 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        {HOURLY_TIME_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomLoadingTime && (
                        <input
                          type="text"
                          value={loadingTime}
                          onChange={(e) => setLoadingTime(e.target.value)}
                          placeholder="예: 오전 09시 30분, 시간협의"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">희망 하차시간</label>
                      <select
                        value={isCustomUnloadingTime ? '__CUSTOM__' : unloadingTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomUnloadingTime(true);
                            if (HOURLY_TIME_VALUES.includes(unloadingTime)) {
                              setUnloadingTime('');
                            }
                          } else {
                            setIsCustomUnloadingTime(false);
                            setUnloadingTime(val);
                          }
                        }}
                        className="w-full h-9 px-2 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        {HOURLY_TIME_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomUnloadingTime && (
                        <input
                          type="text"
                          value={unloadingTime}
                          onChange={(e) => setUnloadingTime(e.target.value)}
                          placeholder="예: 오후 02시 30분, 도착협의"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          요청자 *
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowRequesterManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showRequesterManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        required={!isCustomRequester}
                        value={isCustomRequester ? '__CUSTOM__' : requester}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomRequester(true);
                            if (effectiveRequesters.includes(requester)) {
                              setRequester('');
                            }
                          } else {
                            setIsCustomRequester(false);
                            setRequester(val);
                          }
                        }}
                        className="w-full h-9 px-2 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="">요청자 선택</option>
                        {effectiveRequesters.map((req) => (
                          <option key={req} value={req}>
                            {req}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomRequester && (
                        <input
                          type="text"
                          required
                          value={requester}
                          onChange={(e) => setRequester(e.target.value)}
                          placeholder="예: 이찬호 매니저"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                  </div>

                  {showRequesterManager && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          요청자 · 담당자 공통 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">요청자·출발·경유·도착 담당자 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newRequesterInput}
                          onChange={(e) => setNewRequesterInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddRequesterPreset();
                            }
                          }}
                          placeholder="새 요청자 이름/직급 입력 (예: 홍길동 책임)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddRequesterPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveRequesters.map((item, idx) => (
                          <div
                            key={`${item}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingReqIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingReqValue}
                                  onChange={(e) => setEditingReqValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedRequesterPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedRequesterPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingReqIdx(null);
                                    setEditingReqValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{item}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReqIdx(idx);
                                      setEditingReqValue(item);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteRequesterPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 1.5: Origin, Waypoint & Destination Managers + Phone Numbers (Above Route) */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* 출발지 담당자 */}
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          출발지 담당자
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowOriginMgrPanel((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showOriginMgrPanel ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        value={isCustomOriginManager ? '__CUSTOM__' : originManager}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomOriginManager(true);
                            if (effectiveOriginManagers.includes(originManager)) {
                              setOriginManager('');
                            }
                          } else {
                            setIsCustomOriginManager(false);
                            setOriginManager(val);
                          }
                        }}
                        aria-label="출발지 담당자"
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="">담당자 선택</option>
                        {effectiveOriginManagers.map((mgr) => (
                          <option key={mgr} value={mgr}>
                            {mgr}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomOriginManager && (
                        <input
                          type="text"
                          value={originManager}
                          onChange={(e) => setOriginManager(e.target.value)}
                          placeholder="출발지 담당자 입력"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                      <input
                        type="tel"
                        value={originPhone}
                        onChange={(e) => setOriginPhone(e.target.value)}
                        placeholder="출발지 담당자 전화번호"
                        aria-label="출발지 담당자 전화번호"
                        className="mt-1.5 w-full h-8 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                      />
                    </div>

                    {/* 경유지 담당자 */}
                    <div>
                      {waypointItems.length === 0 ? (
                        <div>
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <label className="block text-xs font-medium text-slate-700">
                              경유지 담당자
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowWaypointMgrPanel((v) => !v)}
                              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                            >
                              <Settings2 className="w-3 h-3" />
                              {showWaypointMgrPanel ? '닫기' : '관리'}
                            </button>
                          </div>
                          <select
                            value={isCustomEmptyWaypointManager ? '__CUSTOM__' : emptyWaypointManager}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__CUSTOM__') {
                                setIsCustomEmptyWaypointManager(true);
                                if (effectiveWaypointManagers.includes(emptyWaypointManager)) {
                                  setEmptyWaypointManager('');
                                }
                              } else {
                                setIsCustomEmptyWaypointManager(false);
                                setEmptyWaypointManager(val);
                              }
                            }}
                            aria-label="경유지 담당자"
                            className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                          >
                            <option value="">담당자 선택</option>
                            {effectiveWaypointManagers.map((mgr) => (
                              <option key={mgr} value={mgr}>
                                {mgr}
                              </option>
                            ))}
                            <option value="__CUSTOM__">직접입력</option>
                          </select>
                          {isCustomEmptyWaypointManager && (
                            <input
                              type="text"
                              value={emptyWaypointManager}
                              onChange={(e) => setEmptyWaypointManager(e.target.value)}
                              placeholder="경유지 담당자 입력"
                              className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                            />
                          )}
                          <input
                            type="tel"
                            value={emptyWaypointPhone}
                            onChange={(e) => setEmptyWaypointPhone(e.target.value)}
                            placeholder="경유지 담당자 전화번호"
                            aria-label="경유지 담당자 전화번호"
                            className="mt-1.5 w-full h-8 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                          />
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {waypointItems.map((wp, idx) => (
                            <div key={idx}>
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <label className="block text-xs font-medium text-slate-700">
                                  {waypointItems.length > 1
                                    ? `경유지 ${idx + 1} 담당자`
                                    : '경유지 담당자'}
                                </label>
                                {idx === 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setShowWaypointMgrPanel((v) => !v)}
                                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                                  >
                                    <Settings2 className="w-3 h-3" />
                                    {showWaypointMgrPanel ? '닫기' : '관리'}
                                  </button>
                                )}
                              </div>
                              <select
                                value={wp.isCustomManager ? '__CUSTOM__' : wp.manager}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setWaypointItems((prev) =>
                                    prev.map((item, i) => {
                                      if (i !== idx) return item;
                                      if (val === '__CUSTOM__') {
                                        return {
                                          ...item,
                                          manager: effectiveWaypointManagers.includes(item.manager)
                                            ? ''
                                            : item.manager,
                                          isCustomManager: true,
                                        };
                                      }
                                      return { ...item, manager: val, isCustomManager: false };
                                    })
                                  );
                                }}
                                aria-label={`경유지 ${idx + 1} 담당자`}
                                className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                              >
                                <option value="">담당자 선택</option>
                                {effectiveWaypointManagers.map((mgr) => (
                                  <option key={mgr} value={mgr}>
                                    {mgr}
                                  </option>
                                ))}
                                <option value="__CUSTOM__">직접입력</option>
                              </select>
                              {wp.isCustomManager && (
                                <input
                                  type="text"
                                  value={wp.manager}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setWaypointItems((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, manager: val } : item
                                      )
                                    );
                                  }}
                                  placeholder={
                                    waypointItems.length > 1
                                      ? `경유지 ${idx + 1} 담당자 입력`
                                      : '경유지 담당자 입력'
                                  }
                                  className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                                />
                              )}
                              <input
                                type="tel"
                                value={wp.phone}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setWaypointItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, phone: val } : item
                                    )
                                  );
                                }}
                                placeholder={
                                  waypointItems.length > 1
                                    ? `경유지 ${idx + 1} 담당자 전화번호`
                                    : '경유지 담당자 전화번호'
                                }
                                aria-label={`경유지 ${idx + 1} 담당자 전화번호`}
                                className="mt-1.5 w-full h-8 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 도착지 담당자 */}
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          도착지 담당자
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowDestMgrPanel((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showDestMgrPanel ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        value={isCustomDestManager ? '__CUSTOM__' : destinationManager}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomDestManager(true);
                            if (effectiveDestManagers.includes(destinationManager)) {
                              setDestinationManager('');
                            }
                          } else {
                            setIsCustomDestManager(false);
                            setDestinationManager(val);
                          }
                        }}
                        aria-label="도착지 담당자"
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="">담당자 선택</option>
                        {effectiveDestManagers.map((mgr) => (
                          <option key={mgr} value={mgr}>
                            {mgr}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomDestManager && (
                        <input
                          type="text"
                          value={destinationManager}
                          onChange={(e) => setDestinationManager(e.target.value)}
                          placeholder="도착지 담당자 입력"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                      <input
                        type="tel"
                        value={destinationPhone}
                        onChange={(e) => setDestinationPhone(e.target.value)}
                        placeholder="도착지 담당자 전화번호"
                        aria-label="도착지 담당자 전화번호"
                        className="mt-1.5 w-full h-8 px-2.5 text-xs font-mono-tabular rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                      />
                    </div>
                  </div>

                  {showOriginMgrPanel && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          출발지 담당자 · 요청자 공통 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">요청자·출발·경유·도착 담당자 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newOriginMgrInput}
                          onChange={(e) => setNewOriginMgrInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddOriginManagerPreset();
                            }
                          }}
                          placeholder="새 출발지 담당자 입력 (예: 김담당)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddOriginManagerPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveOriginManagers.map((item, idx) => (
                          <div
                            key={`${item}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingOriginMgrIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingOriginMgrValue}
                                  onChange={(e) => setEditingOriginMgrValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedOriginManagerPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedOriginManagerPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingOriginMgrIdx(null);
                                    setEditingOriginMgrValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{item}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOriginMgrIdx(idx);
                                      setEditingOriginMgrValue(item);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteOriginManagerPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {showWaypointMgrPanel && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          경유지 담당자 · 요청자 공통 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">요청자·출발·경유·도착 담당자 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newWpMgrInput}
                          onChange={(e) => setNewWpMgrInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddWaypointManagerPreset();
                            }
                          }}
                          placeholder="새 경유지 담당자 입력 (예: 홍담당)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddWaypointManagerPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveWaypointManagers.map((item, idx) => (
                          <div
                            key={`${item}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingWpMgrIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingWpMgrValue}
                                  onChange={(e) => setEditingWpMgrValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedWaypointManagerPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedWaypointManagerPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingWpMgrIdx(null);
                                    setEditingWpMgrValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{item}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingWpMgrIdx(idx);
                                      setEditingWpMgrValue(item);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteWaypointManagerPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {showDestMgrPanel && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          도착지 담당자 · 요청자 공통 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">요청자·출발·경유·도착 담당자 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newDestMgrInput}
                          onChange={(e) => setNewDestMgrInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddDestManagerPreset();
                            }
                          }}
                          placeholder="새 도착지 담당자 입력 (예: 박담당)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddDestManagerPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveDestManagers.map((item, idx) => (
                          <div
                            key={`${item}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingDestMgrIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingDestMgrValue}
                                  onChange={(e) => setEditingDestMgrValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedDestManagerPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedDestManagerPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDestMgrIdx(null);
                                    setEditingDestMgrValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{item}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDestMgrIdx(idx);
                                      setEditingDestMgrValue(item);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteDestManagerPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 2: Route */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      운송 노선 (출발지 · 경유지 · 도착지)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLocationManager((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      {showLocationManager ? '공통 거점 관리 닫기' : '공통 거점 추가·수정·삭제'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">출발지 *</label>
                      <select
                        required={!isCustomOrigin}
                        value={isCustomOrigin ? '__CUSTOM__' : origin}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomOrigin(true);
                            if (effectiveLocations.includes(origin)) {
                              setOrigin('');
                            }
                          } else {
                            setIsCustomOrigin(false);
                            setOrigin(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="">출발지 선택</option>
                        {effectiveLocations.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomOrigin && (
                        <input
                          type="text"
                          required
                          list="known-sites-list"
                          value={origin}
                          onChange={(e) => setOrigin(e.target.value)}
                          placeholder="출발지 업체명 입력"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                      <div className="mt-1.5 space-y-1.5">
                        <input
                          type="text"
                          value={originAddress}
                          onChange={(e) => setOriginAddress(e.target.value)}
                          placeholder="출발지 주소 입력"
                          aria-label="출발지 주소"
                          className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          경유지 {waypointItems.length > 0 ? `(${waypointItems.length}곳)` : '(없으면 -)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (waypointItems.length === 0) {
                              setWaypointItems([
                                {
                                  value: '',
                                  isCustom: false,
                                  address: emptyWaypointAddress,
                                  phone: emptyWaypointPhone,
                                  manager: emptyWaypointManager,
                                  isCustomManager: isCustomEmptyWaypointManager,
                                },
                              ]);
                              setEmptyWaypointAddress('');
                              setEmptyWaypointPhone('');
                              setEmptyWaypointManager('');
                              setIsCustomEmptyWaypointManager(false);
                            } else {
                              setWaypointItems((prev) => [
                                ...prev,
                                {
                                  value: '',
                                  isCustom: false,
                                  address: '',
                                  phone: '',
                                  manager: '',
                                  isCustomManager: false,
                                },
                              ]);
                            }
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Plus className="w-3 h-3" />
                          추가
                        </button>
                      </div>
                      {waypointItems.length === 0 ? (
                        <>
                          <select
                            value="-"
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '-') return;
                              if (val === '__CUSTOM__') {
                                setWaypointItems([
                                  {
                                    value: '',
                                    isCustom: true,
                                    address: emptyWaypointAddress,
                                    phone: emptyWaypointPhone,
                                    manager: emptyWaypointManager,
                                    isCustomManager: isCustomEmptyWaypointManager,
                                  },
                                ]);
                              } else {
                                setWaypointItems([
                                  {
                                    value: val,
                                    isCustom: false,
                                    address: emptyWaypointAddress,
                                    phone: emptyWaypointPhone,
                                    manager: emptyWaypointManager,
                                    isCustomManager: isCustomEmptyWaypointManager,
                                  },
                                ]);
                              }
                              setEmptyWaypointAddress('');
                              setEmptyWaypointPhone('');
                              setEmptyWaypointManager('');
                              setIsCustomEmptyWaypointManager(false);
                            }}
                            className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                          >
                            <option value="-">없음 (-)</option>
                            {effectiveLocations.map((loc) => (
                              <option key={loc} value={loc}>
                                {loc}
                              </option>
                            ))}
                            <option value="__CUSTOM__">직접입력</option>
                          </select>
                          <div className="mt-1.5 space-y-1.5">
                            <input
                              type="text"
                              value={emptyWaypointAddress}
                              onChange={(e) => setEmptyWaypointAddress(e.target.value)}
                              placeholder="경유지 주소 입력"
                              aria-label="경유지 주소"
                              className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2.5">
                          {waypointItems.map((wp, idx) => (
                            <div key={idx} className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                {waypointItems.length > 1 && (
                                  <span className="text-[11px] font-mono-tabular font-semibold text-slate-500 w-4 shrink-0 text-center">
                                    {idx + 1}
                                  </span>
                                )}
                                <select
                                  value={wp.isCustom ? '__CUSTOM__' : wp.value}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setWaypointItems((prev) =>
                                      prev.map((item, i) => {
                                        if (i !== idx) return item;
                                        if (val === '__CUSTOM__') {
                                          return {
                                            ...item,
                                            value: effectiveLocations.includes(item.value)
                                              ? ''
                                              : item.value,
                                            isCustom: true,
                                          };
                                        }
                                        return { ...item, value: val, isCustom: false };
                                      })
                                    );
                                  }}
                                  className="flex-1 min-w-0 h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                                >
                                  <option value="">경유지 선택</option>
                                  {effectiveLocations.map((loc) => (
                                    <option key={loc} value={loc}>
                                      {loc}
                                    </option>
                                  ))}
                                  <option value="__CUSTOM__">직접입력</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWaypointItems((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  title="경유지 삭제"
                                  aria-label={`경유지 ${idx + 1} 삭제`}
                                  className="h-9 px-2 text-slate-400 hover:text-red-600 hover:bg-red-50 border border-slate-200 rounded-md transition-colors shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {wp.isCustom && (
                                <input
                                  type="text"
                                  list="known-sites-list"
                                  value={wp.value}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setWaypointItems((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, value: val } : item
                                      )
                                    );
                                  }}
                                  placeholder={`경유지 ${idx + 1} 업체명 입력`}
                                  className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                                />
                              )}
                              <input
                                type="text"
                                value={wp.address}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setWaypointItems((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, address: val } : item
                                    )
                                  );
                                }}
                                placeholder={
                                  waypointItems.length > 1
                                    ? `경유지 ${idx + 1} 주소 입력`
                                    : '경유지 주소 입력'
                                }
                                aria-label={`경유지 ${idx + 1} 주소`}
                                className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">도착지 *</label>
                      <select
                        required={!isCustomDestination}
                        value={isCustomDestination ? '__CUSTOM__' : destination}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomDestination(true);
                            if (effectiveLocations.includes(destination)) {
                              setDestination('');
                            }
                          } else {
                            setIsCustomDestination(false);
                            setDestination(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="">도착지 선택</option>
                        {effectiveLocations.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomDestination && (
                        <input
                          type="text"
                          required
                          list="known-sites-list"
                          value={destination}
                          onChange={(e) => setDestination(e.target.value)}
                          placeholder="도착지 업체명 입력"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                      <div className="mt-1.5 space-y-1.5">
                        <input
                          type="text"
                          value={destinationAddress}
                          onChange={(e) => setDestinationAddress(e.target.value)}
                          placeholder="도착지 주소 입력"
                          aria-label="도착지 주소"
                          className="w-full h-8 px-2.5 text-xs rounded-md border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-800"
                        />
                      </div>
                    </div>
                    <datalist id="known-sites-list">
                      {effectiveLocations.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  {showLocationManager && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          출발지·경유지·도착지 공통 거점 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">출발·경유·도착지 동시 반영</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newLocationInput}
                          onChange={(e) => setNewLocationInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddLocationPreset();
                            }
                          }}
                          placeholder="새 거점/업체명 입력 (예: 평택공장, 화성센터)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddLocationPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto">
                        {effectiveLocations.map((loc, idx) => (
                          <div
                            key={`${loc}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingLocIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingLocValue}
                                  onChange={(e) => setEditingLocValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedLocationPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedLocationPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLocIdx(null);
                                    setEditingLocValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{loc}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLocIdx(idx);
                                      setEditingLocValue(loc);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteLocationPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 3: Cargo Details (Total Weight Removed) */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-4">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">품목구분</label>
                        <button
                          type="button"
                          onClick={() => setShowCategoryManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showCategoryManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        value={isCustomCategory ? '__CUSTOM__' : itemCategory}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomCategory(true);
                            if (effectiveCategories.includes(itemCategory)) {
                              setItemCategory('');
                            }
                          } else {
                            setIsCustomCategory(false);
                            setItemCategory(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        {effectiveCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomCategory && (
                        <input
                          type="text"
                          required
                          value={itemCategory}
                          onChange={(e) => setItemCategory(e.target.value)}
                          placeholder="예: 시작품, 금형, 반품"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                    <div className="sm:col-span-8">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        {isEditingItemNameLabel ? (
                          <div className="flex items-center gap-1.5 flex-1">
                            <input
                              type="text"
                              value={itemNameLabelDraft}
                              onChange={(e) => setItemNameLabelDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveItemNameLabel();
                                }
                              }}
                              placeholder="항목 이름 입력"
                              className="h-6 px-2 text-xs rounded border border-blue-400 bg-white focus:outline-none flex-1 max-w-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveItemNameLabel()}
                              className="px-2 h-6 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                            >
                              저장
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsEditingItemNameLabel(false);
                                setItemNameLabelDraft(effectiveItemNameLabel);
                              }}
                              className="px-2 h-6 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <>
                            <label className="block text-xs font-medium text-slate-700">
                              {effectiveItemNameLabel} *
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setItemNameLabelDraft(effectiveItemNameLabel);
                                setIsEditingItemNameLabel(true);
                              }}
                              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950 shrink-0"
                            >
                              <Pencil className="w-3 h-3" />
                              이름변경
                            </button>
                          </>
                        )}
                      </div>
                      <input
                        type="text"
                        required
                        value={itemName}
                        onChange={(e) => setItemName(e.target.value)}
                        placeholder="예: NQ6e RECL 부품, 리벳팅 지그"
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-yellow-400 bg-yellow-100 focus:bg-yellow-50 focus:outline-none focus:border-yellow-600"
                      />
                    </div>
                  </div>

                  {showCategoryManager && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          품목구분 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">저장 시 전체 기기 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newCategoryInput}
                          onChange={(e) => setNewCategoryInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddCategoryPreset();
                            }
                          }}
                          placeholder="새 품목구분 입력 (예: 시작품, 금형)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddCategoryPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveCategories.map((cat, idx) => (
                          <div
                            key={`${cat}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingCatIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingCatValue}
                                  onChange={(e) => setEditingCatValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedCategoryPreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedCategoryPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatIdx(null);
                                    setEditingCatValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{cat}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCatIdx(idx);
                                      setEditingCatValue(cat);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCategoryPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 4 moved to Right Column above auto-calculation result */}

                {/* Section 5: Tonnage, Vehicle Count & Body Type Selection */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">요청 톤수</label>
                        <button
                          type="button"
                          onClick={() => setShowTonnageManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showTonnageManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        value={isCustomTonnage ? '__CUSTOM__' : requestedTonnage}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomTonnage(true);
                            if (effectiveTonnages.includes(requestedTonnage)) {
                              setRequestedTonnage('');
                            }
                          } else {
                            setIsCustomTonnage(false);
                            setRequestedTonnage(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        {effectiveTonnages.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomTonnage && (
                        <input
                          type="text"
                          required
                          value={requestedTonnage}
                          onChange={(e) => setRequestedTonnage(e.target.value)}
                          placeholder="예: 11톤, 1.4톤, 다마스"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">차량대수 (대)</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        required
                        value={vehicleCount}
                        onChange={(e) => setVehicleCount(Number(e.target.value))}
                        className="w-full h-9 px-2.5 text-xs font-mono-tabular text-right rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-medium text-slate-700">요청 차종</label>
                        <button
                          type="button"
                          onClick={() => setShowBodyTypeManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showBodyTypeManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        value={isCustomBodyType ? '__CUSTOM__' : requestedBodyType}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomBodyType(true);
                            if (effectiveBodyTypes.includes(requestedBodyType)) {
                              setRequestedBodyType('');
                            }
                          } else {
                            setIsCustomBodyType(false);
                            setRequestedBodyType(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        {effectiveBodyTypes.map((bt) => (
                          <option key={bt} value={bt}>
                            {bt}
                          </option>
                        ))}
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomBodyType && (
                        <input
                          type="text"
                          required
                          value={requestedBodyType}
                          onChange={(e) => setRequestedBodyType(e.target.value)}
                          placeholder="예: 탑차, 리프트, 무진동, 호루"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        확정 톤수 (배차담당)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={confirmedTonnage}
                          onChange={(e) => setConfirmedTonnage(e.target.value)}
                          placeholder="예: 3.5톤 윙 / 합차(NO.1)"
                          className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmedTonnage(
                              formatShortTonnage(
                                recommendation.recommendedTonnage,
                                recommendation.suggestedBodyType
                              )
                            )
                          }
                          title="권장 톤수·차종 즉시 적용"
                          className="px-2.5 h-9 text-xs font-medium rounded border border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100 whitespace-nowrap shrink-0"
                        >
                          권장적용
                        </button>
                      </div>
                    </div>
                  </div>

                  {showTonnageManager && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          요청 톤수 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">저장 시 전체 기기 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newTonnageInput}
                          onChange={(e) => setNewTonnageInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddTonnagePreset();
                            }
                          }}
                          placeholder="새 톤수 입력 (예: 11톤, 1.4톤, 다마스)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddTonnagePreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveTonnages.map((ton, idx) => (
                          <div
                            key={`${ton}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingTonIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingTonValue}
                                  onChange={(e) => setEditingTonValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedTonnagePreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedTonnagePreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTonIdx(null);
                                    setEditingTonValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{ton}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTonIdx(idx);
                                      setEditingTonValue(ton);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteTonnagePreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {showBodyTypeManager && (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-blue-950">
                          요청 차종 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-slate-500">저장 시 전체 기기 공통 적용</span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newBodyTypeInput}
                          onChange={(e) => setNewBodyTypeInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleAddBodyTypePreset();
                            }
                          }}
                          placeholder="새 차종 입력 (예: 탑차, 리프트, 무진동)"
                          className="flex-1 h-8 px-2.5 text-xs rounded border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddBodyTypePreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-semibold rounded bg-blue-900 text-white hover:bg-blue-800 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveBodyTypes.map((bt, idx) => (
                          <div
                            key={`${bt}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs"
                          >
                            {editingBodyIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingBodyValue}
                                  onChange={(e) => setEditingBodyValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveEditedBodyTypePreset(idx);
                                    }
                                  }}
                                  className="flex-1 min-w-0 h-7 px-2 text-xs rounded border border-blue-400 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedBodyTypePreset(idx)}
                                  className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBodyIdx(null);
                                    setEditingBodyValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-slate-800 font-medium">{bt}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBodyIdx(idx);
                                      setEditingBodyValue(bt);
                                    }}
                                    title="수정"
                                    className="p-1 text-slate-500 hover:text-blue-800 rounded hover:bg-slate-100"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteBodyTypePreset(idx)}
                                    title="삭제"
                                    className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 6: Notes & Urgent Exception */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isEditingNotesLabel ? (
                      <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                        <input
                          type="text"
                          value={notesLabelDraft}
                          onChange={(e) => setNotesLabelDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveNotesLabel();
                            }
                          }}
                          placeholder="비고 제목 입력"
                          className="h-7 px-2 text-xs rounded border border-blue-400 bg-white focus:outline-none flex-1 max-w-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveNotesLabel()}
                          className="px-2 h-7 text-[11px] font-semibold rounded bg-blue-900 text-white shrink-0"
                        >
                          저장
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingNotesLabel(false);
                            setNotesLabelDraft(effectiveNotesLabel);
                          }}
                          className="px-2 h-7 text-[11px] rounded bg-slate-100 text-slate-600 shrink-0"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <label className="block text-xs font-medium text-slate-700">
                          {effectiveNotesLabel}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setNotesLabelDraft(effectiveNotesLabel);
                            setIsEditingNotesLabel(true);
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-800 hover:text-blue-950"
                        >
                          <Pencil className="w-3 h-3" />
                          제목수정
                        </button>
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUrgentException}
                        onChange={(e) => setIsUrgentException(e.target.checked)}
                        className="rounded border-slate-300 text-red-600 focus:ring-red-600"
                      />
                      4단계 긴급 예외 배차 (16:30 이후/당일)
                    </label>
                  </div>

                  {isUrgentException && (
                    <input
                      type="text"
                      value={urgentApprover}
                      onChange={(e) => setUrgentApprover(e.target.value)}
                      placeholder="승인자 (파트장/팀장 성명) 및 라인 정지 등 긴급 사유 필수 기재"
                      className="w-full h-9 px-2.5 text-xs rounded-md border border-red-300 bg-red-50/40 focus:outline-none focus:border-red-600"
                    />
                  )}

                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="예: 실적재량 검증 후 5톤→3.5톤 하향 조정 / 우천 대비 윙 요청"
                    className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 focus:outline-none focus:border-blue-800"
                  />
                </div>
              </div>

              {/* Right Column: PLT/Loading Inputs + Live Verification & 2D Visualizer */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        1100×1100 PLT 수량 (매)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={pltCount}
                        onChange={(e) => setPltCount(Number(e.target.value))}
                        className="w-full h-9 px-2.5 text-xs font-mono-tabular text-right rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">상·하차 방식</label>
                      <select
                        value={isCustomLoadingMethod ? '__CUSTOM__' : loadingMethod}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomLoadingMethod(true);
                            if (LOADING_METHOD_PRESETS.includes(loadingMethod as LoadingMethod)) {
                              setLoadingMethod('');
                            }
                          } else {
                            setIsCustomLoadingMethod(false);
                            setLoadingMethod(val);
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                      >
                        <option value="지게차">지게차</option>
                        <option value="호이스트">호이스트 (카고 필수)</option>
                        <option value="크레인">크레인 (카고 필수)</option>
                        <option value="수작업">수작업</option>
                        <option value="__CUSTOM__">직접입력</option>
                      </select>
                      {isCustomLoadingMethod && (
                        <input
                          type="text"
                          required
                          value={loadingMethod}
                          onChange={(e) => setLoadingMethod(e.target.value)}
                          placeholder="예: 리프트, 도크, 핸드자키"
                          className="mt-1.5 w-full h-9 px-2.5 text-xs rounded-md border border-slate-300 bg-white focus:outline-none focus:border-blue-800"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasJig}
                        onChange={(e) => setHasJig(e.target.checked)}
                        className="rounded border-slate-300 text-blue-900 focus:ring-blue-800"
                      />
                      설비·용접지그 적재 포함
                    </label>
                  </div>

                  {hasJig && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">장 (L mm)</label>
                        <input
                          type="number"
                          min={100}
                          step={50}
                          value={jigLength}
                          onChange={(e) => setJigLength(Number(e.target.value))}
                          className="w-full h-8 px-2 text-xs font-mono-tabular text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">폭 (W mm)</label>
                        <input
                          type="number"
                          min={100}
                          step={50}
                          value={jigWidth}
                          onChange={(e) => setJigWidth(Number(e.target.value))}
                          className="w-full h-8 px-2 text-xs font-mono-tabular text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">고 (H mm)</label>
                        <input
                          type="number"
                          min={100}
                          step={50}
                          value={jigHeight}
                          onChange={(e) => setJigHeight(Number(e.target.value))}
                          className="w-full h-8 px-2 text-xs font-mono-tabular text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">수량 (대)</label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={jigQty}
                          onChange={(e) => setJigQty(Number(e.target.value))}
                          className="w-full h-8 px-2 text-xs font-mono-tabular text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-blue-900">
                      표준 적재 자동 산출 결과
                    </span>
                    <span className="text-sm font-bold text-blue-950">
                      권장: {recommendation.recommendedTonnage} ({recommendation.suggestedBodyType})
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{recommendation.reason}</p>
                  <p className="text-xs text-slate-600">{recommendation.bodyReason}</p>
                </div>

                <CargoBedVisualizer
                  tonnage={
                    TONNAGE_ORDER.includes(requestedTonnage as TonnageClass)
                      ? (requestedTonnage as TonnageClass)
                      : recommendation.recommendedTonnage
                  }
                  pltCount={pltCount}
                  jigSpec={jigSpecString}
                  jigQty={hasJig ? jigQty : 0}
                  totalWeightKg={totalWeightKg}
                />

                {issues.length > 0 && (
                  <div className="space-y-2">
                    {issues.map((issue, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 text-xs p-3 rounded-lg border ${
                          issue.level === 'error'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{issue.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                {previewOverlaps.length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <GitMerge className="w-4 h-4" />
                      ±1일 동일·경유 노선 사전 감지 ({previewOverlaps.length}건)
                    </div>
                    {previewOverlaps.map((ov) => (
                      <div key={ov.targetId} className="text-xs text-amber-800">
                        · {ov.suggestion}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 text-xs font-semibold rounded-md bg-blue-900 text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {isSaving
                  ? '저장 중...'
                  : editingEntry
                    ? '수정 내역 저장'
                    : '배차 관리대장에 등록'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
