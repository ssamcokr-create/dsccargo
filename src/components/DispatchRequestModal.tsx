import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  GitMerge,
  Pencil,
  Plus,
  Save,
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
  DEFAULT_SITE_MANAGERS,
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
  generateKakaoRequestText,
  parseKakaoRequestText,
  resolveTonnageClass,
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
  onSave: (
    data: Omit<DispatchEntry, 'id' | 'no'>,
    existingId?: string
  ) => Promise<{ ok: boolean; error?: string } | boolean>;
}

const LOADING_METHOD_PRESETS: LoadingMethod[] = ['지게차', '호이스트', '크레인', '수작업'];

const HOURLY_TIME_OPTIONS: Array<{ value: string; label: string }> = Array.from(
  { length: 19 },
  (_, idx) => {
    const hour = idx + 6;
    const value = `${String(hour).padStart(2, '0')}시`;
    const label = `${String(hour).padStart(2, '0')}:00`;
    return { value, label };
  }
);
const HOURLY_TIME_VALUES = HOURLY_TIME_OPTIONS.map((o) => o.value);

const LOADING_TIME_OPTIONS = [
  { value: '지금즉시배차', label: '지금즉시배차' },
  ...HOURLY_TIME_OPTIONS,
];
const LOADING_TIME_VALUES = LOADING_TIME_OPTIONS.map((o) => o.value);

const getTodayIso = () => new Date().toISOString().slice(0, 10);

const REQUIRED_EMPTY_FIELD_CLASS =
  'border-yellow-400 bg-yellow-100 text-[#111113] placeholder:text-[#111113]/50 focus:bg-yellow-50 focus:outline-none focus:border-yellow-500';
const FILLED_FIELD_CLASS =
  'border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]';

interface WaypointItem {
  manager: string;
  isCustomManager: boolean;
  value: string;
  isCustom: boolean;
}

const parseWaypointsList = (
  rawLocations: string,
  rawManagers: string,
  rawPhones: string,
  knownLocations: string[],
  knownManagers: string[]
): WaypointItem[] => {
  const locParts =
    !rawLocations || rawLocations.trim() === '-' || /^(없음|생략)$/i.test(rawLocations.trim())
      ? []
      : rawLocations
          .split(',')
          .map((part) => part.trim())
          .filter((part) => part && part !== '-');
  const mgrParts = rawManagers ? rawManagers.split(',').map((part) => part.trim()) : [];
  const phoneParts = rawPhones ? rawPhones.split(',').map((part) => part.trim()) : [];
  const count = Math.max(locParts.length, mgrParts.filter(Boolean).length);
  if (count === 0) {
    return [];
  }
  return Array.from({ length: count }, (_, idx) => {
    const locVal = locParts[idx] || '';
    const mgrBase = mgrParts[idx] || '';
    const phoneBase = phoneParts[idx] || '';
    const mgrVal = mgrBase && phoneBase ? `${mgrBase} / ${phoneBase}` : mgrBase || phoneBase;
    return {
      manager: mgrVal,
      isCustomManager: Boolean(mgrVal) && !knownManagers.includes(mgrVal),
      value: locVal,
      isCustom: Boolean(locVal) && !knownLocations.includes(locVal),
    };
  });
};

export const DispatchRequestModal: React.FC<DispatchRequestModalProps> = ({
  isOpen,
  editingEntry,
  existingEntries,
  requesterPresets,
  originManagerPresets,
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
  const effectiveSiteManagers =
    originManagerPresets.length > 0 ? originManagerPresets : DEFAULT_SITE_MANAGERS;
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
  const [loadingDate, setLoadingDate] = useState('');
  const [loadingTime, setLoadingTime] = useState('');
  const [isCustomLoadingTime, setIsCustomLoadingTime] = useState<boolean>(false);
  const [unloadingDate, setUnloadingDate] = useState('');
  const [unloadingTime, setUnloadingTime] = useState('');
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
  const [origin, setOrigin] = useState('');
  const [isCustomOrigin, setIsCustomOrigin] = useState<boolean>(false);
  const [originManager, setOriginManager] = useState('');
  const [isCustomOriginManager, setIsCustomOriginManager] = useState<boolean>(false);
  const [waypointItems, setWaypointItems] = useState<WaypointItem[]>([]);
  const [waypointManagerChoice, setWaypointManagerChoice] = useState<'' | '-'>('');
  const [waypointLocationChoice, setWaypointLocationChoice] = useState<'' | '-'>('');
  const [destination, setDestination] = useState('');
  const [isCustomDestination, setIsCustomDestination] = useState<boolean>(false);
  const [destinationManager, setDestinationManager] = useState('');
  const [isCustomDestinationManager, setIsCustomDestinationManager] = useState<boolean>(false);
  const [requestedTonnage, setRequestedTonnage] = useState<string>('');
  const [isCustomTonnage, setIsCustomTonnage] = useState<boolean>(false);
  const [vehicleCount, setVehicleCount] = useState<string>('');
  const [requestedBodyType, setRequestedBodyType] = useState<string>('');
  const [isCustomBodyType, setIsCustomBodyType] = useState<boolean>(false);
  const [confirmedTonnage, setConfirmedTonnage] = useState<string>('검증대기');
  const [isCustomConfirmedTonnage, setIsCustomConfirmedTonnage] = useState<boolean>(false);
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

  const [showSiteManagerPanel, setShowSiteManagerPanel] = useState(false);
  const [showLocationPanel, setShowLocationPanel] = useState(false);
  const [newSiteManagerInput, setNewSiteManagerInput] = useState('');
  const [editingSiteMgrIdx, setEditingSiteMgrIdx] = useState<number | null>(null);
  const [editingSiteMgrValue, setEditingSiteMgrValue] = useState('');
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
  const [saveError, setSaveError] = useState('');
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setIsSaving(false);
    setSaveError('');
    setShowSaveConfirm(false);
    setActiveTab('form');
    setParseFeedback(null);
    setCopiedKakao(false);
    setShowRequesterManager(false);
    setShowSiteManagerPanel(false);
    setShowLocationPanel(false);
    setShowCategoryManager(false);
    setShowTonnageManager(false);
    setShowBodyTypeManager(false);
    setEditingReqIdx(null);
    setEditingSiteMgrIdx(null);
    setEditingLocIdx(null);
    setEditingCatIdx(null);
    setEditingTonIdx(null);
    setEditingBodyIdx(null);
    setNewRequesterInput('');
    setNewSiteManagerInput('');
    setNewLocationInput('');
    setNewCategoryInput('');
    setNewTonnageInput('');
    setNewBodyTypeInput('');
    setIsEditingNotesLabel(false);
    setNotesLabelDraft(effectiveNotesLabel);
    setIsEditingItemNameLabel(false);
    setItemNameLabelDraft(effectiveItemNameLabel);

    if (editingEntry) {
      const initLoadTime = editingEntry.loadingTime || '';
      const initUnloadTime = editingEntry.unloadingTime !== undefined ? editingEntry.unloadingTime : '';
      setRequestDate(editingEntry.requestDate || getTodayIso());
      setLoadingDate(editingEntry.loadingDate || '');
      setLoadingTime(initLoadTime);
      setIsCustomLoadingTime(Boolean(initLoadTime) && !LOADING_TIME_VALUES.includes(initLoadTime));
      setUnloadingDate(editingEntry.unloadingDate || editingEntry.loadingDate || '');
      setUnloadingTime(initUnloadTime);
      setIsCustomUnloadingTime(
        Boolean(initUnloadTime) && initUnloadTime !== '선택없음' && !HOURLY_TIME_VALUES.includes(initUnloadTime)
      );
      setRequester(editingEntry.requester || '');
      setIsCustomRequester(
        Boolean(editingEntry.requester) && !effectiveRequesters.includes(editingEntry.requester)
      );
      setItemCategory(editingEntry.itemCategory);
      setIsCustomCategory(!effectiveCategories.includes(editingEntry.itemCategory));
      setItemName(editingEntry.itemName || '');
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
      setOrigin(editingEntry.origin || '');
      setIsCustomOrigin(
        Boolean(editingEntry.origin) && !effectiveLocations.includes(editingEntry.origin)
      );
      const initOriginManager =
        editingEntry.originManager && editingEntry.originPhone
          ? `${editingEntry.originManager} / ${editingEntry.originPhone}`
          : editingEntry.originManager || editingEntry.originPhone || '';
      setOriginManager(initOriginManager);
      setIsCustomOriginManager(
        Boolean(initOriginManager) && !effectiveSiteManagers.includes(initOriginManager)
      );
      const parsedWps = parseWaypointsList(
        editingEntry.waypoints,
        editingEntry.waypointsManager || '',
        editingEntry.waypointsPhone || '',
        effectiveLocations,
        effectiveSiteManagers
      );
      setWaypointItems(parsedWps);
      setWaypointManagerChoice(parsedWps.length === 0 ? '-' : '');
      setWaypointLocationChoice(parsedWps.length === 0 ? '-' : '');
      setDestination(editingEntry.destination || '');
      setIsCustomDestination(
        Boolean(editingEntry.destination) && !effectiveLocations.includes(editingEntry.destination)
      );
      const initDestinationManager =
        editingEntry.destinationManager && editingEntry.destinationPhone
          ? `${editingEntry.destinationManager} / ${editingEntry.destinationPhone}`
          : editingEntry.destinationManager || editingEntry.destinationPhone || '';
      setDestinationManager(initDestinationManager);
      setIsCustomDestinationManager(
        Boolean(initDestinationManager) && !effectiveSiteManagers.includes(initDestinationManager)
      );
      setRequestedTonnage(editingEntry.requestedTonnage || '');
      setIsCustomTonnage(
        Boolean(editingEntry.requestedTonnage) && !effectiveTonnages.includes(editingEntry.requestedTonnage)
      );
      setVehicleCount(editingEntry.vehicleCount ? String(editingEntry.vehicleCount) : '');
      setRequestedBodyType(editingEntry.requestedBodyType || '');
      setIsCustomBodyType(
        Boolean(editingEntry.requestedBodyType) && !effectiveBodyTypes.includes(editingEntry.requestedBodyType)
      );
      const initConfirmed = editingEntry.confirmedTonnage || '검증대기';
      setConfirmedTonnage(initConfirmed);
      setIsCustomConfirmedTonnage(
        initConfirmed !== '검증대기' && !effectiveTonnages.includes(initConfirmed)
      );
      setLoadingMethod(editingEntry.loadingMethod);
      setIsCustomLoadingMethod(!LOADING_METHOD_PRESETS.includes(editingEntry.loadingMethod as LoadingMethod));
      setIsUrgentException(Boolean(editingEntry.isUrgentException));
      setUrgentApprover(editingEntry.urgentApprover || '');
      setNotes(editingEntry.notes);
    } else {
      const defaultCat = effectiveCategories[0] || '부품';
      setRequestDate(getTodayIso());
      setLoadingDate('');
      setLoadingTime('');
      setIsCustomLoadingTime(false);
      setUnloadingDate('');
      setUnloadingTime('');
      setIsCustomUnloadingTime(false);
      setRequester('');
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
      setOrigin('');
      setIsCustomOrigin(false);
      setOriginManager('');
      setIsCustomOriginManager(false);
      setWaypointItems([]);
      setWaypointManagerChoice('');
      setWaypointLocationChoice('');
      setDestination('');
      setIsCustomDestination(false);
      setDestinationManager('');
      setIsCustomDestinationManager(false);
      setRequestedTonnage('');
      setIsCustomTonnage(false);
      setVehicleCount('');
      setRequestedBodyType('');
      setIsCustomBodyType(false);
      setConfirmedTonnage('검증대기');
      setIsCustomConfirmedTonnage(false);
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

  const waypointsManager = useMemo(() => {
    return waypointItems
      .map((item) => item.manager.trim())
      .filter((val) => val && val !== '-')
      .join(', ');
  }, [waypointItems]);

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
    const parsedOrigMgr = [parsed.originManager, parsed.originPhone].filter(Boolean).join(' / ');
    if (parsedOrigMgr) {
      setOriginManager(parsedOrigMgr);
      setIsCustomOriginManager(!effectiveSiteManagers.includes(parsedOrigMgr));
    }
    if (parsed.waypoints || parsed.waypointsManager || parsed.waypointsPhone) {
      const parsedWps = parseWaypointsList(
        parsed.waypoints || '',
        parsed.waypointsManager || '',
        parsed.waypointsPhone || '',
        effectiveLocations,
        effectiveSiteManagers
      );
      setWaypointItems(parsedWps);
      if (parsedWps.length === 0) {
        setWaypointManagerChoice('-');
        setWaypointLocationChoice('-');
      }
    }
    if (parsed.destination) {
      setDestination(parsed.destination);
      setIsCustomDestination(!effectiveLocations.includes(parsed.destination));
    }
    const parsedDestMgr = [parsed.destinationManager, parsed.destinationPhone].filter(Boolean).join(' / ');
    if (parsedDestMgr) {
      setDestinationManager(parsedDestMgr);
      setIsCustomDestinationManager(!effectiveSiteManagers.includes(parsedDestMgr));
    }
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
      originAddress: editingEntry?.originAddress || '',
      originManager: originManager.trim(),
      originPhone: '',
      waypoints,
      waypointsAddress: editingEntry?.waypointsAddress || '',
      waypointsPhone: '',
      waypointsManager,
      destination,
      destinationAddress: editingEntry?.destinationAddress || '',
      destinationPhone: '',
      destinationManager: destinationManager.trim(),
      itemName,
      pltCount,
      jigSpec: jigSpecString,
      jigQty: hasJig ? jigQty : 0,
      totalWeightKg,
      requestedTonnage,
      requestedBodyType,
      vehicleCount: Math.max(1, Number(vehicleCount) || 1),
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
    if (requester === oldVal) {
      setRequester(trimmed);
      setIsCustomRequester(false);
    }
    setEditingReqIdx(null);
    setEditingReqValue('');
  };

  const handleDeleteRequesterPreset = async (idx: number) => {
    const target = effectiveRequesters[idx];
    const next = effectiveRequesters.filter((_, i) => i !== idx);
    await onUpdatePresets({ requesters: next });
    if (requester === target) {
      setRequester(next[0] || '');
      setIsCustomRequester(next.length === 0);
    }
    if (editingReqIdx === idx) {
      setEditingReqIdx(null);
      setEditingReqValue('');
    }
  };

  const handleAddSiteManagerPreset = async () => {
    const trimmed = newSiteManagerInput.trim();
    if (!trimmed || effectiveSiteManagers.includes(trimmed)) return;
    const next = [...effectiveSiteManagers, trimmed];
    await onUpdatePresets({
      originManagers: next,
      waypointManagers: next,
      destinationManagers: next,
    });
    setNewSiteManagerInput('');
  };

  const handleSaveEditedSiteManagerPreset = async (idx: number) => {
    const trimmed = editingSiteMgrValue.trim();
    const oldVal = effectiveSiteManagers[idx];
    if (!trimmed || !oldVal) return;
    const next = effectiveSiteManagers
      .map((item, i) => (i === idx ? trimmed : item))
      .filter((item, i, arr) => arr.indexOf(item) === i);
    await onUpdatePresets({
      originManagers: next,
      waypointManagers: next,
      destinationManagers: next,
    });
    if (originManager === oldVal) {
      setOriginManager(trimmed);
      setIsCustomOriginManager(false);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.manager === oldVal ? { ...item, manager: trimmed, isCustomManager: false } : item
      )
    );
    if (destinationManager === oldVal) {
      setDestinationManager(trimmed);
      setIsCustomDestinationManager(false);
    }
    setEditingSiteMgrIdx(null);
    setEditingSiteMgrValue('');
  };

  const handleDeleteSiteManagerPreset = async (idx: number) => {
    const target = effectiveSiteManagers[idx];
    const next = effectiveSiteManagers.filter((_, i) => i !== idx);
    await onUpdatePresets({
      originManagers: next,
      waypointManagers: next,
      destinationManagers: next,
    });
    if (originManager === target) {
      setIsCustomOriginManager(true);
    }
    setWaypointItems((prev) =>
      prev.map((item) =>
        item.manager === target ? { ...item, isCustomManager: true } : item
      )
    );
    if (destinationManager === target) {
      setIsCustomDestinationManager(true);
    }
    if (editingSiteMgrIdx === idx) {
      setEditingSiteMgrIdx(null);
      setEditingSiteMgrValue('');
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
    if (confirmedTonnage === oldVal) {
      setConfirmedTonnage(trimmed);
      setIsCustomConfirmedTonnage(false);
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
    if (confirmedTonnage === target) {
      setIsCustomConfirmedTonnage(true);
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

  const finalNotesPreview =
    isUrgentException && urgentApprover
      ? `[긴급예외 승인: ${urgentApprover}] ${notes}`.trim()
      : notes.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const missing: string[] = [];
    if (!loadingDate.trim()) missing.push('상차일');
    if (!loadingTime.trim()) missing.push('상차시간');
    if (!unloadingTime.trim()) missing.push('하차시간');
    if (!requester.trim()) missing.push('요청자');
    if (!originManager.trim()) missing.push('출발지 담당자 이름/전화번호');
    if (!origin.trim()) missing.push('출발지 업체명/주소');
    if (waypointItems.length === 0) {
      if (!waypointManagerChoice) missing.push('경유지 담당자 이름/전화번호');
      if (!waypointLocationChoice) missing.push('경유지 업체명/주소');
    } else {
      if (waypointItems.some((w) => !w.manager.trim())) missing.push('경유지 담당자 이름/전화번호');
      if (waypointItems.some((w) => !w.value.trim())) missing.push('경유지 업체명/주소');
    }
    if (!destinationManager.trim()) missing.push('도착지 담당자 이름/전화번호');
    if (!destination.trim()) missing.push('도착지 업체명/주소');
    if (!itemName.trim()) missing.push(effectiveItemNameLabel);
    if (!requestedTonnage.trim()) missing.push('요청 톤수');
    if (!vehicleCount.trim() || Number(vehicleCount) < 1) missing.push('차량대수');
    if (!requestedBodyType.trim()) missing.push('요청 차종');

    if (missing.length > 0) {
      setSaveError(`필수 항목을 입력(또는 선택)해 주세요: ${missing.join(', ')}`);
      return;
    }

    setSaveError('');
    setShowSaveConfirm(true);
  };

  const handleConfirmSave = async () => {
    if (isSaving) return;
    setSaveError('');
    setIsSaving(true);
    try {
      const res = await onSave(
        {
          dispatchStatus: editingEntry ? editingEntry.dispatchStatus ?? '' : '배차대기',
          requestDate: requestDate || loadingDate || getTodayIso(),
          loadingDate,
          loadingTime,
          unloadingDate: unloadingDate || loadingDate,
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
          originAddress: editingEntry?.originAddress || '',
          originManager: originManager.trim(),
          originPhone: '',
          waypoints: waypoints.trim() || '-',
          waypointsAddress: editingEntry?.waypointsAddress || '',
          waypointsPhone: '',
          waypointsManager,
          destination: destination.trim() || '-',
          destinationAddress: editingEntry?.destinationAddress || '',
          destinationPhone: '',
          destinationManager: destinationManager.trim(),
          requestedTonnage: requestedTonnage.trim() || '1톤',
          requestedBodyType: requestedBodyType.trim() || '카고',
          vehicleCount: Math.max(1, Number(vehicleCount) || 1),
          confirmedTonnage: confirmedTonnage.trim() || '검증대기',
          loadingMethod: loadingMethod.trim() || '지게차',
          isUrgentException,
          urgentApprover: urgentApprover.trim(),
          notes: finalNotesPreview,
        },
        editingEntry?.id
      );
      const ok = typeof res === 'boolean' ? res : res.ok;
      if (ok) {
        setShowSaveConfirm(false);
        onClose();
      } else {
        const errMsg =
          typeof res === 'object' && res.error
            ? res.error
            : '배차 내역 저장에 실패했습니다. 입력 내용을 확인해 주세요.';
        setSaveError(errMsg);
        setShowSaveConfirm(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/80 p-4 overflow-y-auto">
      <div className="relative bg-[#1c1c1f] border border-[#f2efeb]/25 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 flex-1 min-w-0">
            <div className="shrink-0">
              <div className="font-mono-tabular uppercase tracking-[0.14em] text-[10px] font-bold text-[#fdba74] leading-none mb-1">
                Dispatch Order &amp; Load Verification
              </div>
              <h2 className="font-display text-base font-extrabold tracking-tight text-[#f2efeb]">
                {editingEntry ? `배차 내역 수정 · NO.${editingEntry.no}` : '신규 용차 배차 요청 및 표준 적재 검증'}
              </h2>
              <p className="text-[11px] font-mono-tabular text-[#f2efeb]/60 mt-0.5">
                1100×1100 PLT 및 지그 치수 기반 권장톤수 자동 산출 · ±1일 동일 노선 중복 감지
              </p>
            </div>
            {previewOverlaps.length > 0 && (
              <div className="border border-[#fdba74] bg-[#fdba74]/15 px-3 py-2 space-y-1 lg:max-w-md max-h-20 overflow-y-auto">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#f2efeb]">
                  <GitMerge className="w-3.5 h-3.5 text-[#fdba74] shrink-0" />
                  ±1일 동일·경유 노선 사전 감지 ({previewOverlaps.length}건)
                </div>
                {previewOverlaps.map((ov) => (
                  <div key={ov.targetId} className="text-[11px] text-[#f2efeb]/85 leading-snug">
                    · {ov.suggestion}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 border border-[#f2efeb]/20 text-[#f2efeb] hover:bg-[#fdba74] hover:text-[#111113] hover:border-[#fdba74] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher & Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-2.5 border-b border-[#f2efeb]/15 bg-[#161618]">
          <div className="flex items-center gap-2 shrink-0">
            {activeTab === 'form' && (
              <button
                type="submit"
                form="dispatch-request-form"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {isSaving
                  ? '저장 중...'
                  : editingEntry
                    ? '수정 내역 저장'
                    : '배차 저장 (내용 확인)'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-bold border border-[#f2efeb]/25 bg-[#111113] text-[#f2efeb] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors whitespace-nowrap"
            >
              취소
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
            <button
              type="button"
              onClick={handleCopyKakaoOutput}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] hover:border-[#fdba74] transition-colors whitespace-nowrap shrink-0"
            >
              {copiedKakao ? <Check className="w-3.5 h-3.5 text-[#fdba74]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKakao ? '카톡 양식 복사됨' : '현재 입력값 카톡 양식 복사'}
            </button>

            <div className="flex items-center gap-0.5 p-0.5 bg-[#111113] border border-[#f2efeb]/20">
              <button
                type="button"
                onClick={() => setActiveTab('form')}
                className={`px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  activeTab === 'form' ? 'bg-[#fdba74] text-[#111113]' : 'text-[#f2efeb]/65 hover:text-[#f2efeb]'
                }`}
              >
                배차 정보 입력 · 적재 검증
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('kakao_paste')}
                className={`px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  activeTab === 'kakao_paste'
                    ? 'bg-[#fdba74] text-[#111113]'
                    : 'text-[#f2efeb]/65 hover:text-[#f2efeb]'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                카카오톡 요청 양식 붙여넣기 (자동 입력)
              </button>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        {activeTab === 'kakao_paste' ? (
          <div className="p-6 space-y-4 overflow-y-auto flex-1 bg-[#161618]">
            <div className="text-xs text-[#f2efeb]/65 bg-[#111113] border border-[#f2efeb]/15 p-3.5 leading-relaxed">
              카카오톡 <span className="font-bold text-[#f2efeb]">[선행기술팀 배차요청방]</span>에 올라온 표준 양식 메시지를 그대로 복사해 아래에 붙여넣으면 요청자, 상차일, 출발·도착지, PLT 수량, 지그 규격, 중량, 요청톤수가 자동으로 파싱됩니다.
            </div>
            <textarea
              value={kakaoRawText}
              onChange={(e) => setKakaoRawText(e.target.value)}
              rows={12}
              placeholder={KAKAO_BLANK_TEMPLATE}
              className="w-full border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb] placeholder:text-[#f2efeb]/35 p-3.5 text-xs font-mono-tabular leading-relaxed focus:outline-none focus:border-[#fdba74]"
            />
            {parseFeedback && (
              <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/40 px-3 py-2">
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
                className="px-3 py-2 text-xs font-bold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/20 hover:border-[#f2efeb]/60 transition-colors"
              >
                예시 텍스트 채우기
              </button>
              <button
                type="button"
                onClick={handleApplyKakaoParse}
                className="px-4 py-2 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors"
              >
                양식 자동 분석 및 입력 반영
              </button>
            </div>
          </div>
        ) : (
          <form id="dispatch-request-form" noValidate onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 bg-[#161618]">
            {saveError && (
              <div className="flex items-start gap-2 text-xs font-bold text-[#fed7aa] bg-[#fdba74]/15 border border-[#fdba74] px-3.5 py-2.5">
                <AlertTriangle className="w-4 h-4 text-[#fdba74] shrink-0 mt-0.5" />
                <span>{saveError}</span>
              </div>
            )}
            {parseFeedback && (
              <div className="text-xs font-semibold text-[#f2efeb] bg-[#111113] border border-[#f2efeb]/25 px-3.5 py-2.5">
                {parseFeedback}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Structured Form Fields */}
              <div className="lg:col-span-7 space-y-5">
                {/* Section 1: Schedule & Requester */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">

                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">상차일 *</label>
                      <input
                        type="date"
                        required
                        value={loadingDate}
                        onChange={(e) => setLoadingDate(e.target.value)}
                        className={`w-full h-9 px-2.5 text-xs font-mono-tabular border ${
                          !loadingDate.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">상차시간 *</label>
                      <select
                        value={isCustomLoadingTime ? '__CUSTOM__' : loadingTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomLoadingTime(true);
                            if (LOADING_TIME_VALUES.includes(loadingTime)) {
                              setLoadingTime('');
                            }
                          } else {
                            setIsCustomLoadingTime(false);
                            setLoadingTime(val);
                          }
                        }}
                        className={`w-full h-9 px-2 text-xs border ${
                          !isCustomLoadingTime && !loadingTime.trim()
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
                      >
                        <option value="">상차시간 선택</option>
                        {LOADING_TIME_OPTIONS.map((opt) => (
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
                          className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                            !loadingTime.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                          }`}
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">하차시간 *</label>
                      <select
                        value={isCustomUnloadingTime ? '__CUSTOM__' : unloadingTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__CUSTOM__') {
                            setIsCustomUnloadingTime(true);
                            if (unloadingTime !== '선택없음' && HOURLY_TIME_VALUES.includes(unloadingTime)) {
                              setUnloadingTime('');
                            }
                          } else {
                            setIsCustomUnloadingTime(false);
                            setUnloadingTime(val);
                          }
                        }}
                        className={`w-full h-9 px-2 text-xs border ${
                          !isCustomUnloadingTime && !unloadingTime.trim()
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
                      >
                        <option value="">하차시간 선택</option>
                        <option value="선택없음">선택없음</option>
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
                          placeholder="예: 14시 30분, 도착협의"
                          className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                            !unloadingTime.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                          }`}
                        />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-bold text-[#f2efeb]">
                          요청자 *
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowRequesterManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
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
                        className={`w-full h-9 px-2 text-xs border ${
                          !isCustomRequester && !requester.trim()
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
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
                          className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                            !requester.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                          }`}
                        />
                      )}
                    </div>
                  </div>

                  {showRequesterManager && (
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          요청자 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">저장 시 전체 기기 공통 적용</span>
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
                          placeholder="예: 이름/직급/업체명/주소/전화번호"
                          className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddRequesterPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveRequesters.map((item, idx) => (
                          <div
                            key={`${item}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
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
                                  className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedRequesterPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingReqIdx(null);
                                    setEditingReqValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-[#f2efeb] font-medium">{item}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReqIdx(idx);
                                      setEditingReqValue(item);
                                    }}
                                    title="수정"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteRequesterPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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
                <div className="space-y-2.5 pt-2 border-t border-[#f2efeb]/15">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#f2efeb]">
                      운송 노선 (출발지 · 경유지 · 도착지)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSiteManagerPanel((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        {showSiteManagerPanel ? '담당자 이름/전화번호 닫기' : '담당자 이름/전화번호 등록'}
                      </button>
                      <span className="text-[#f2efeb]/20 text-xs" aria-hidden="true">|</span>
                      <button
                        type="button"
                        onClick={() => setShowLocationPanel((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        {showLocationPanel ? '업체명/주소 닫기' : '업체명/주소 등록'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">출발지 *</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <span className="block text-[11px] text-[#f2efeb]/60 mb-1">담당자 이름/전화번호 *</span>
                          <select
                            ref={(el) => {
                              if (el && !isCustomOriginManager && !originManager) {
                                el.selectedIndex = -1;
                              }
                            }}
                            aria-label="출발지 담당자 이름/전화번호"
                            value={isCustomOriginManager ? '__CUSTOM__' : originManager}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__CUSTOM__') {
                                setIsCustomOriginManager(true);
                                if (effectiveSiteManagers.includes(originManager)) {
                                  setOriginManager('');
                                }
                              } else {
                                setIsCustomOriginManager(false);
                                setOriginManager(val);
                              }
                            }}
                            className={`w-full h-9 px-2.5 text-xs border ${
                              !isCustomOriginManager && !originManager.trim()
                                ? REQUIRED_EMPTY_FIELD_CLASS
                                : FILLED_FIELD_CLASS
                            }`}
                          >
                            {effectiveSiteManagers.map((person) => (
                              <option key={person} value={person}>
                                {person}
                              </option>
                            ))}
                            <option value="__CUSTOM__">직접입력</option>
                          </select>
                          {isCustomOriginManager && (
                            <input
                              type="text"
                              value={originManager}
                              onChange={(e) => setOriginManager(e.target.value)}
                              placeholder="예: 홍길동 / 010-1234-5678"
                              className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                !originManager.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            />
                          )}
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#f2efeb]/60 mb-1">업체명/주소 *</span>
                          <select
                            ref={(el) => {
                              if (el && !isCustomOrigin && !origin) {
                                el.selectedIndex = -1;
                              }
                            }}
                            aria-label="출발지 업체명/주소"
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
                            className={`w-full h-9 px-2.5 text-xs border ${
                              !isCustomOrigin && !origin.trim()
                                ? REQUIRED_EMPTY_FIELD_CLASS
                                : FILLED_FIELD_CLASS
                            }`}
                          >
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
                              placeholder="출발지 업체명/주소 입력"
                              className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                !origin.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-bold text-[#f2efeb]">
                          경유지 * {waypointItems.length > 0 ? `(${waypointItems.length}곳)` : '(없으면 없음(-))'}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setWaypointItems((prev) => [
                              ...prev,
                              {
                                manager: '',
                                isCustomManager: false,
                                value: '',
                                isCustom: false,
                              },
                            ]);
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                        >
                          <Plus className="w-3 h-3" />
                          추가
                        </button>
                      </div>
                      {waypointItems.length === 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <span className="block text-[11px] text-[#f2efeb]/60 mb-1">담당자 이름/전화번호 *</span>
                            <select
                              ref={(el) => {
                                if (el && !waypointManagerChoice) {
                                  el.selectedIndex = -1;
                                }
                              }}
                              aria-label="경유지 담당자 이름/전화번호"
                              value={waypointManagerChoice}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '' || val === '-') {
                                  setWaypointManagerChoice(val);
                                  return;
                                }
                                setWaypointItems([
                                  {
                                    manager: val === '__CUSTOM__' ? '' : val,
                                    isCustomManager: val === '__CUSTOM__',
                                    value: '',
                                    isCustom: false,
                                  },
                                ]);
                              }}
                              className={`w-full h-9 px-2.5 text-xs border ${
                                !waypointManagerChoice ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            >
                              <option value="-">없음 (-)</option>
                              {effectiveSiteManagers.map((person) => (
                                <option key={person} value={person}>
                                  {person}
                                </option>
                              ))}
                              <option value="__CUSTOM__">직접입력</option>
                            </select>
                          </div>
                          <div>
                            <span className="block text-[11px] text-[#f2efeb]/60 mb-1">업체명/주소 *</span>
                            <select
                              ref={(el) => {
                                if (el && !waypointLocationChoice) {
                                  el.selectedIndex = -1;
                                }
                              }}
                              aria-label="경유지 업체명/주소"
                              value={waypointLocationChoice}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '' || val === '-') {
                                  setWaypointLocationChoice(val);
                                  return;
                                }
                                setWaypointItems([
                                  {
                                    manager: '',
                                    isCustomManager: false,
                                    value: val === '__CUSTOM__' ? '' : val,
                                    isCustom: val === '__CUSTOM__',
                                  },
                                ]);
                              }}
                              className={`w-full h-9 px-2.5 text-xs border ${
                                !waypointLocationChoice ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            >
                              <option value="-">없음 (-)</option>
                              {effectiveLocations.map((loc) => (
                                <option key={loc} value={loc}>
                                  {loc}
                                </option>
                              ))}
                              <option value="__CUSTOM__">직접입력</option>
                            </select>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {waypointItems.map((wp, idx) => (
                            <div key={idx} className="space-y-1.5">
                              <div className="flex items-start gap-2">
                                {waypointItems.length > 1 && (
                                  <span className="text-[11px] font-mono-tabular font-semibold text-[#f2efeb]/60 w-4 shrink-0 text-center pt-7">
                                    {idx + 1}
                                  </span>
                                )}
                                <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div>
                                    <span className="block text-[11px] text-[#f2efeb]/60 mb-1">담당자 이름/전화번호 *</span>
                                    <select
                                      aria-label={`경유지 ${idx + 1} 담당자 이름/전화번호`}
                                      value={wp.isCustomManager ? '__CUSTOM__' : wp.manager}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setWaypointItems((prev) =>
                                          prev.map((item, i) => {
                                            if (i !== idx) return item;
                                            if (val === '__CUSTOM__') {
                                              return {
                                                ...item,
                                                manager: effectiveSiteManagers.includes(item.manager)
                                                  ? ''
                                                  : item.manager,
                                                isCustomManager: true,
                                              };
                                            }
                                            return { ...item, manager: val, isCustomManager: false };
                                          })
                                        );
                                      }}
                                      className={`w-full h-9 px-2.5 text-xs border ${
                                        !wp.isCustomManager && !wp.manager.trim()
                                          ? REQUIRED_EMPTY_FIELD_CLASS
                                          : FILLED_FIELD_CLASS
                                      }`}
                                    >
                                      <option value="">담당자 이름/전화번호 선택</option>
                                      {effectiveSiteManagers.map((person) => (
                                        <option key={person} value={person}>
                                          {person}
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
                                        placeholder={`경유지 ${idx + 1} 담당자 이름/전화번호 입력`}
                                        className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                          !wp.manager.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                                        }`}
                                      />
                                    )}
                                  </div>
                                  <div>
                                    <span className="block text-[11px] text-[#f2efeb]/60 mb-1">업체명/주소 *</span>
                                    <select
                                      aria-label={`경유지 ${idx + 1} 업체명/주소`}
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
                                      className={`w-full h-9 px-2.5 text-xs border ${
                                        !wp.isCustom && !wp.value.trim()
                                          ? REQUIRED_EMPTY_FIELD_CLASS
                                          : FILLED_FIELD_CLASS
                                      }`}
                                    >
                                      <option value="">업체명/주소 선택</option>
                                      {effectiveLocations.map((loc) => (
                                        <option key={loc} value={loc}>
                                          {loc}
                                        </option>
                                      ))}
                                      <option value="__CUSTOM__">직접입력</option>
                                    </select>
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
                                        placeholder={`경유지 ${idx + 1} 업체명/주소 입력`}
                                        className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                          !wp.value.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                                        }`}
                                      />
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWaypointItems((prev) => {
                                      const next = prev.filter((_, i) => i !== idx);
                                      if (next.length === 0) {
                                        setWaypointManagerChoice('');
                                        setWaypointLocationChoice('');
                                      }
                                      return next;
                                    });
                                  }}
                                  title="경유지 삭제"
                                  aria-label={`경유지 ${idx + 1} 삭제`}
                                  className="mt-5 h-9 px-2 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#fdba74]/15 border border-[#f2efeb]/20 bg-[#111113] transition-colors shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">도착지 *</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <span className="block text-[11px] text-[#f2efeb]/60 mb-1">담당자 이름/전화번호 *</span>
                          <select
                            ref={(el) => {
                              if (el && !isCustomDestinationManager && !destinationManager) {
                                el.selectedIndex = -1;
                              }
                            }}
                            aria-label="도착지 담당자 이름/전화번호"
                            value={isCustomDestinationManager ? '__CUSTOM__' : destinationManager}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__CUSTOM__') {
                                setIsCustomDestinationManager(true);
                                if (effectiveSiteManagers.includes(destinationManager)) {
                                  setDestinationManager('');
                                }
                              } else {
                                setIsCustomDestinationManager(false);
                                setDestinationManager(val);
                              }
                            }}
                            className={`w-full h-9 px-2.5 text-xs border ${
                              !isCustomDestinationManager && !destinationManager.trim()
                                ? REQUIRED_EMPTY_FIELD_CLASS
                                : FILLED_FIELD_CLASS
                            }`}
                          >
                            {effectiveSiteManagers.map((person) => (
                              <option key={person} value={person}>
                                {person}
                              </option>
                            ))}
                            <option value="__CUSTOM__">직접입력</option>
                          </select>
                          {isCustomDestinationManager && (
                            <input
                              type="text"
                              value={destinationManager}
                              onChange={(e) => setDestinationManager(e.target.value)}
                              placeholder="예: 홍길동 / 010-1234-5678"
                              className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                !destinationManager.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            />
                          )}
                        </div>
                        <div>
                          <span className="block text-[11px] text-[#f2efeb]/60 mb-1">업체명/주소 *</span>
                          <select
                            ref={(el) => {
                              if (el && !isCustomDestination && !destination) {
                                el.selectedIndex = -1;
                              }
                            }}
                            aria-label="도착지 업체명/주소"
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
                            className={`w-full h-9 px-2.5 text-xs border ${
                              !isCustomDestination && !destination.trim()
                                ? REQUIRED_EMPTY_FIELD_CLASS
                                : FILLED_FIELD_CLASS
                            }`}
                          >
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
                              placeholder="도착지 업체명/주소 입력"
                              className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                                !destination.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                              }`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                    <datalist id="known-sites-list">
                      {effectiveLocations.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  {showSiteManagerPanel && (
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          담당자 이름/전화번호 관리 (출발·경유·도착 공통)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">출발·경유·도착지 동시 반영</span>
                      </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newSiteManagerInput}
                            onChange={(e) => setNewSiteManagerInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleAddSiteManagerPreset();
                              }
                            }}
                            placeholder="예: 홍길동 / 010-1234-5678"
                            className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAddSiteManagerPreset()}
                            className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            추가
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 max-h-40 overflow-y-auto">
                          {effectiveSiteManagers.map((mgr, idx) => (
                            <div
                              key={`${mgr}-${idx}`}
                              className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
                            >
                              {editingSiteMgrIdx === idx ? (
                                <>
                                  <input
                                    type="text"
                                    value={editingSiteMgrValue}
                                    onChange={(e) => setEditingSiteMgrValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void handleSaveEditedSiteManagerPreset(idx);
                                      }
                                    }}
                                    className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveEditedSiteManagerPreset(idx)}
                                    className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                  >
                                    저장
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSiteMgrIdx(null);
                                      setEditingSiteMgrValue('');
                                    }}
                                    className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span className="truncate text-[#f2efeb] font-medium">{mgr}</span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingSiteMgrIdx(idx);
                                        setEditingSiteMgrValue(mgr);
                                      }}
                                      title="수정"
                                      className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteSiteManagerPreset(idx)}
                                      title="삭제"
                                      className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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

                  {showLocationPanel && (
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          업체명/주소 관리 (출발·경유·도착 공통)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">출발·경유·도착지 동시 반영</span>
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
                            placeholder="예: 업체명 / 주소 입력"
                            className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAddLocationPreset()}
                            className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            추가
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 max-h-40 overflow-y-auto">
                          {effectiveLocations.map((loc, idx) => (
                            <div
                              key={`${loc}-${idx}`}
                              className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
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
                                    className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveEditedLocationPreset(idx)}
                                    className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                  >
                                    저장
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLocIdx(null);
                                      setEditingLocValue('');
                                    }}
                                    className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                  >
                                    취소
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span className="truncate text-[#f2efeb] font-medium">{loc}</span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingLocIdx(idx);
                                        setEditingLocValue(loc);
                                      }}
                                      title="수정"
                                      className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteLocationPreset(idx)}
                                      title="삭제"
                                      className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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
                <div className="space-y-3 pt-2 border-t border-[#f2efeb]/15">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-12">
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
                              className="h-6 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none flex-1 max-w-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveItemNameLabel()}
                              className="px-2 h-6 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                            >
                              저장
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsEditingItemNameLabel(false);
                                setItemNameLabelDraft(effectiveItemNameLabel);
                              }}
                              className="px-2 h-6 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <>
                            <label className="block text-xs font-bold text-[#f2efeb]">
                              {effectiveItemNameLabel} *
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setItemNameLabelDraft(effectiveItemNameLabel);
                                setIsEditingItemNameLabel(true);
                              }}
                              className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74] shrink-0"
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
                        className={`w-full h-9 px-2.5 text-xs border ${
                          !itemName.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                        }`}
                      />
                    </div>
                  </div>

                  {showCategoryManager && (
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          품목구분 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">저장 시 전체 기기 공통 적용</span>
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
                          className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddCategoryPreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveCategories.map((cat, idx) => (
                          <div
                            key={`${cat}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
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
                                  className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedCategoryPreset(idx)}
                                  className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatIdx(null);
                                    setEditingCatValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-[#f2efeb] font-medium">{cat}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCatIdx(idx);
                                      setEditingCatValue(cat);
                                    }}
                                    title="수정"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCategoryPreset(idx)}
                                    title="삭제"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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
                <div className="space-y-3 pt-2 border-t border-[#f2efeb]/15">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-bold text-[#f2efeb]">요청 톤수 *</label>
                        <button
                          type="button"
                          onClick={() => setShowTonnageManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showTonnageManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        ref={(el) => {
                          if (el && !isCustomTonnage && !requestedTonnage) {
                            el.selectedIndex = -1;
                          }
                        }}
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
                        className={`w-full h-9 px-2.5 text-xs border ${
                          !isCustomTonnage && !requestedTonnage.trim()
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
                      >
                        {effectiveTonnages.map((t) => (
                          <option key={t} value={t}>
                            {t === '5톤' ? '5톤 (표준)' : t}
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
                          className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                            !requestedTonnage.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                          }`}
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#f2efeb] mb-1">차량대수 (대) *</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        required
                        value={vehicleCount}
                        onChange={(e) => setVehicleCount(e.target.value)}
                        placeholder="대수 입력 (예: 1)"
                        className={`w-full h-9 px-2.5 text-xs font-mono-tabular text-right border ${
                          !vehicleCount.trim() || Number(vehicleCount) < 1
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-bold text-[#f2efeb]">요청 차종 *</label>
                        <button
                          type="button"
                          onClick={() => setShowBodyTypeManager((v) => !v)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                        >
                          <Settings2 className="w-3 h-3" />
                          {showBodyTypeManager ? '닫기' : '관리'}
                        </button>
                      </div>
                      <select
                        ref={(el) => {
                          if (el && !isCustomBodyType && !requestedBodyType) {
                            el.selectedIndex = -1;
                          }
                        }}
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
                        className={`w-full h-9 px-2.5 text-xs border ${
                          !isCustomBodyType && !requestedBodyType.trim()
                            ? REQUIRED_EMPTY_FIELD_CLASS
                            : FILLED_FIELD_CLASS
                        }`}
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
                          className={`mt-1.5 w-full h-9 px-2.5 text-xs border ${
                            !requestedBodyType.trim() ? REQUIRED_EMPTY_FIELD_CLASS : FILLED_FIELD_CLASS
                          }`}
                        />
                      )}
                    </div>
                  </div>

                  {showTonnageManager && (
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          요청 · 확정 톤수 공통 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">요청 톤수 · 확정 톤수 동시 반영 (전체 기기 공통)</span>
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
                          className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddTonnagePreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveTonnages.map((ton, idx) => (
                          <div
                            key={`${ton}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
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
                                  className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedTonnagePreset(idx)}
                                  className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTonIdx(null);
                                    setEditingTonValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-[#f2efeb] font-medium">{ton}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTonIdx(idx);
                                      setEditingTonValue(ton);
                                    }}
                                    title="수정"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteTonnagePreset(idx)}
                                    title="삭제"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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
                    <div className="border border-[#f2efeb]/25 bg-[#111113] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#f2efeb]">
                          요청 차종 항목 관리 (추가 · 수정 · 삭제)
                        </span>
                        <span className="text-[11px] text-[#f2efeb]/55">저장 시 전체 기기 공통 적용</span>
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
                          className="flex-1 h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:bg-[#09090b] focus:outline-none focus:border-[#fdba74]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddBodyTypePreset()}
                          className="inline-flex items-center gap-1 px-3 h-8 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] transition-colors shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          추가
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                        {effectiveBodyTypes.map((bt, idx) => (
                          <div
                            key={`${bt}-${idx}`}
                            className="flex items-center justify-between gap-1.5 bg-[#1c1c1f] border border-[#f2efeb]/15 px-2.5 py-1.5 text-xs"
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
                                  className="flex-1 min-w-0 h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEditedBodyTypePreset(idx)}
                                  className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBodyIdx(null);
                                    setEditingBodyValue('');
                                  }}
                                  className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                                >
                                  취소
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="truncate text-[#f2efeb] font-medium">{bt}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBodyIdx(idx);
                                      setEditingBodyValue(bt);
                                    }}
                                    title="수정"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#f2efeb] hover:bg-[#f2efeb]/10"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteBodyTypePreset(idx)}
                                    title="삭제"
                                    className="p-1 text-[#f2efeb]/60 hover:text-[#fdba74] hover:bg-[#f2efeb]/10"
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

              </div>

              {/* Right Column: Urgent Dispatch + 2D Visualizer with PLT/Loading Inputs + Live Verification */}
              <div className="lg:col-span-5 space-y-3">
                {/* Section 6: Notes & Urgent Exception */}
                <div className="space-y-2 border border-[#f2efeb]/20 bg-[#1c1c1f] p-3">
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
                          className="h-7 px-2 text-xs border border-[#fdba74] bg-[#111113] text-[#f2efeb] focus:outline-none flex-1 max-w-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveNotesLabel()}
                          className="px-2 h-7 text-[11px] font-bold bg-[#fdba74] text-[#111113] shrink-0"
                        >
                          저장
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingNotesLabel(false);
                            setNotesLabelDraft(effectiveNotesLabel);
                          }}
                          className="px-2 h-7 text-[11px] border border-[#f2efeb]/20 bg-[#111113] text-[#f2efeb]/70 shrink-0"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <label className="block text-xs font-bold text-[#f2efeb]">
                          {effectiveNotesLabel}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setNotesLabelDraft(effectiveNotesLabel);
                            setIsEditingNotesLabel(true);
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#f2efeb]/80 hover:text-[#fdba74]"
                        >
                          <Pencil className="w-3 h-3" />
                          제목수정
                        </button>
                      </div>
                    )}
                    <label className="inline-flex items-center gap-2 text-sm font-extrabold text-[#f2efeb] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isUrgentException}
                        onChange={(e) => setIsUrgentException(e.target.checked)}
                        className="w-4 h-4 border-[#f2efeb]/30 accent-[#fdba74]"
                      />
                      긴급 배차시 체크
                    </label>
                  </div>

                  {isUrgentException && (
                    <input
                      type="text"
                      value={urgentApprover}
                      onChange={(e) => setUrgentApprover(e.target.value)}
                      placeholder="승인자 (파트장/팀장 성명) 및 라인 정지 등 긴급 사유 필수 기재"
                      className="w-full h-8 px-2.5 text-xs border border-[#fdba74] bg-[#fdba74]/10 text-[#f2efeb] placeholder:text-[#f2efeb]/50 focus:bg-[#111113] focus:outline-none focus:border-[#fdba74]"
                    />
                  )}
                </div>

                <CargoBedVisualizer
                  tonnage={
                    resolveTonnageClass(requestedTonnage) ?? recommendation.recommendedTonnage
                  }
                  pltCount={pltCount}
                  jigSpec={jigSpecString}
                  jigQty={hasJig ? jigQty : 0}
                  totalWeightKg={totalWeightKg}
                  hideStatusSummary
                  hideDimensionsSummary
                  compact
                  topSlot={
                    <div className="border border-[#f2efeb]/15 bg-[#111113] p-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-bold text-[#f2efeb] mb-1">
                            1100×1100 PLT 수량 (매)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={pltCount}
                            onChange={(e) => setPltCount(Number(e.target.value))}
                            className="w-full h-8 px-2.5 text-xs font-mono-tabular text-right border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] focus:outline-none focus:border-[#fdba74]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-[#f2efeb] mb-1">상·하차 방식</label>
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
                            className="w-full h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] focus:outline-none focus:border-[#fdba74]"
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
                              className="mt-1.5 w-full h-8 px-2.5 text-xs border border-[#f2efeb]/20 bg-[#1c1c1f] text-[#f2efeb] placeholder:text-[#f2efeb]/40 focus:outline-none focus:border-[#fdba74]"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  }
                />

                {issues.length > 0 && (
                  <div className="space-y-2">
                    {issues.map((issue, idx) => (
                      <div
                        key={idx}
                        className={`flex items-start gap-2 text-xs p-3 border ${
                          issue.level === 'error'
                            ? 'bg-[#fdba74]/15 border-[#fdba74] text-[#fed7aa] font-medium'
                            : 'bg-amber-500/10 border-amber-400/50 text-amber-300'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{issue.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </form>
        )}

        {showSaveConfirm && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center bg-[#09090b]/80 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dispatch-save-confirm-title"
          >
            <div className="w-full max-w-lg bg-[#1c1c1f] border border-[#f2efeb]/25 shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#f2efeb]/15 bg-[#111113] text-[#f2efeb] flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#fdba74] shrink-0" />
                <div>
                  <h3 id="dispatch-save-confirm-title" className="text-sm font-extrabold tracking-tight">
                    {editingEntry ? '수정된 배차 내용을 저장하시겠습니까?' : '신규 배차 요청 내용을 한 번 더 확인해 주세요'}
                  </h3>
                  <p className="text-[11px] text-[#f2efeb]/60 mt-0.5">
                    아래 입력 내용을 확인한 후 [최종 확인 · 저장]을 누르면 즉시 저장됩니다.
                  </p>
                </div>
              </div>

              <div className="p-5 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2.5 bg-[#111113] border border-[#f2efeb]/15 p-3">
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">상차일 · 시간</span>
                    <span className="font-bold font-mono-tabular text-[#f2efeb]">
                      {loadingDate} ({loadingTime || '미지정'})
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">하차시간</span>
                    <span className="font-bold font-mono-tabular text-[#f2efeb]">{unloadingTime || '선택없음'}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">요청자</span>
                    <span className="font-bold text-[#f2efeb]">{requester}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">요청 차량 · 대수</span>
                    <span className="font-extrabold text-[#fed7aa]">
                      {requestedTonnage} / {requestedBodyType} / {Math.max(1, Number(vehicleCount) || 1)}대
                    </span>
                  </div>
                </div>

                <div className="bg-[#111113] border border-[#f2efeb]/15 p-3 space-y-1.5">
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">{effectiveItemNameLabel}</span>
                    <span className="font-extrabold text-[#f2efeb]">{itemName}</span>
                  </div>
                  <div>
                    <span className="text-[11px] text-[#f2efeb]/55 block">운송 노선</span>
                    <span className="font-semibold text-[#f2efeb]">
                      {origin}
                      {waypoints && waypoints !== '-' ? ` → (경유: ${waypoints})` : ''}
                      {` → ${destination}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[#f2efeb]/65 pt-1.5 border-t border-[#f2efeb]/15">
                    <span>PLT: {pltCount}매</span>
                    <span>지그: {jigSpecString}{hasJig ? ` (${jigQty}대)` : ''}</span>
                    <span>상·하차: {loadingMethod}</span>
                  </div>
                  {finalNotesPreview && (
                    <div className="text-[11px] text-[#f2efeb] pt-1.5 border-t border-[#f2efeb]/15">
                      <span className="font-bold">비고:</span> {finalNotesPreview}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-[#f2efeb]/15 bg-[#111113] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSaveConfirm(false)}
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-bold border border-[#f2efeb]/25 bg-[#1c1c1f] text-[#f2efeb] hover:bg-[#f2efeb] hover:text-[#111113] transition-colors"
                >
                  돌아가서 수정
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmSave()}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-[#fdba74] text-[#111113] hover:bg-[#fed7aa] disabled:opacity-60 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isSaving ? '저장 중...' : '최종 확인 · 저장'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
