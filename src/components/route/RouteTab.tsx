import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Car,
  Bus,
  Train,
  Plane,
  Bike,
  Footprints,
  GripVertical,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Clock,
  AlertTriangle,
  Sparkles,
  Edit3,
  Check,
  X,
} from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { TRAVEL_MODES } from '../../engine';
import type { Stop, TravelMode } from '../../types';
import { fetchStopTipsWithFallback, type StopTipsSuggestion } from '../../utils/aiClient';
import { RoutePinMap } from './RoutePinMap';
import { ModalPortal } from '../ui/ModalPortal';

function ModeIcon({ mode, className = 'w-3.5 h-3.5' }: { mode: TravelMode; className?: string }) {
  switch (mode) {
    case 'car':
      return <Car className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'train':
      return <Train className={className} />;
    case 'flight':
      return <Plane className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'walk':
      return <Footprints className={className} />;
  }
}

interface SortableStopCardProps {
  stop: Stop;
  index: number;
  totalCount: number;
  isClosed: boolean;
  warnings: string[];
  onMoveUp: () => void;
  onMoveDown: () => void;
  onUpdate: (stop: Stop) => Promise<void>;
  onDelete: () => void;
  onShowTips: (stop: Stop) => void;
}

const SortableStopCard: React.FC<SortableStopCardProps> = ({
  stop,
  index,
  totalCount,
  isClosed,
  warnings,
  onMoveUp,
  onMoveDown,
  onUpdate,
  onDelete,
  onShowTips,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stop.id,
    disabled: isClosed,
  });

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(stop.name);
  const [arrivalAt, setArrivalAt] = useState(stop.arrivalAt || '');
  const [departureAt, setDepartureAt] = useState(stop.departureAt || '');
  const [notes, setNotes] = useState(stop.notes || '');
  const [timeError, setTimeError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!editing) {
      setName(stop.name);
      setArrivalAt(stop.arrivalAt || '');
      setDepartureAt(stop.departureAt || '');
      setNotes(stop.notes || '');
      setTimeError(null);
    }
  }, [stop.name, stop.arrivalAt, stop.departureAt, stop.notes, editing]);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  const roleLabel =
    index === 0 ? 'Origin' : index === totalCount - 1 ? 'Destination' : `Stop ${index}`;

  const saveEdit = async () => {
    if (savingEdit || !name.trim()) return;
    if (
      arrivalAt &&
      departureAt &&
      new Date(departureAt).getTime() < new Date(arrivalAt).getTime()
    ) {
      setTimeError('Departure time cannot be earlier than arrival time.');
      return;
    }
    setTimeError(null);
    setSavingEdit(true);
    try {
      await onUpdate({
        ...stop,
        name: name.trim(),
        arrivalAt: arrivalAt || undefined,
        departureAt: departureAt || undefined,
        notes: notes.trim() || undefined,
      });
      setEditing(false);
    } catch (err) {
      setTimeError(err instanceof Error ? err.message : 'Could not save stop.');
    } finally {
      setSavingEdit(false);
    }
  };

  const stayHours =
    stop.stayMinutes && stop.stayMinutes > 0
      ? stop.stayMinutes >= 60
        ? `${Math.floor(stop.stayMinutes / 60)}h ${stop.stayMinutes % 60}m stay`
        : `${stop.stayMinutes}m stay`
      : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="p-4 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10 shadow-soft space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          {!isClosed && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Drag to reorder ${stop.name}`}
              className="mt-0.5 p-1 rounded-lg text-slate-400 hover:text-coral-500 cursor-grab active:cursor-grabbing"
            >
              <GripVertical className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full ${
                  index === 0
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : index === totalCount - 1
                    ? 'bg-coral-500/15 text-coral-600 dark:text-coral-400'
                    : 'bg-calmBlue-500/15 text-calmBlue-600 dark:text-calmBlue-400'
                }`}
              >
                {roleLabel}
              </span>
              {stayHours && (
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {stayHours}
                </span>
              )}
            </div>

            {!editing ? (
              <h3 className="text-base font-heading font-bold text-slate-900 dark:text-white mt-1">
                {stop.name}
              </h3>
            ) : (
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/15 text-sm font-bold w-full"
              />
            )}
          </div>
        </div>

        {/* Stop Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onShowTips(stop)}
            title="View stop tips (places & local food)"
            className="px-2 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-medium flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3" />
            <span className="hidden sm:inline">Tips</span>
          </button>

          {!isClosed && (
            <>
              <button
                type="button"
                disabled={index === 0}
                onClick={onMoveUp}
                aria-label="Move stop up"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={index === totalCount - 1}
                onClick={onMoveDown}
                aria-label="Move stop down"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                aria-label="Edit stop details"
                className="p-1.5 rounded-lg text-slate-400 hover:text-coral-500"
              >
                {editing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              </button>
              {totalCount > 2 && (
                <button
                  type="button"
                  onClick={onDelete}
                  aria-label={`Remove ${stop.name}`}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Inline Times & Notes View or Editor */}
      {!editing ? (
        <div className="space-y-1 pl-1">
          {(stop.arrivalAt || stop.departureAt) && (
            <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {stop.arrivalAt && <span>Arr: {stop.arrivalAt.replace('T', ' ')}</span>}
              {stop.departureAt && <span>Dep: {stop.departureAt.replace('T', ' ')}</span>}
            </div>
          )}
          {stop.notes && (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {stop.notes}
            </p>
          )}
        </div>
      ) : (
        <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-0.5">
                Arrival Date & Time
              </label>
              <input
                type="datetime-local"
                value={arrivalAt}
                onChange={(e) => setArrivalAt(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-400 mb-0.5">
                Departure Date & Time
              </label>
              <input
                type="datetime-local"
                value={departureAt}
                onChange={(e) => setDepartureAt(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
              />
            </div>
          </div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (stay, meetup spot, train number...)"
            className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
          />
          {timeError && <p className="text-[11px] text-rose-500 font-medium">{timeError}</p>}
          <button
            type="button"
            disabled={savingEdit}
            onClick={saveEdit}
            className="px-4 py-1.5 rounded-xl bg-coral-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{savingEdit ? 'Saving...' : 'Save Stop'}</span>
          </button>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{warnings.join(' ')}</span>
        </div>
      )}
    </div>
  );
};

export const RouteTab: React.FC = () => {
  const {
    tripState,
    orderedStops,
    routeWarnings,
    addOrInsertStop,
    updateStop,
    reorderStops,
    removeStop,
  } = useTrip();

  const [insertModalAfter, setInsertModalAfter] = useState<number | null>(null);
  const [newStopName, setNewStopName] = useState('');
  const [newStopMode, setNewStopMode] = useState<TravelMode>('car');
  const [newStopArrival, setNewStopArrival] = useState('');
  const [newStopDeparture, setNewStopDeparture] = useState('');
  const [newStopNotes, setNewStopNotes] = useState('');
  const [submittingStop, setSubmittingStop] = useState(false);
  const [stopFormError, setStopFormError] = useState<string | null>(null);

  const [tipsModalStop, setTipsModalStop] = useState<Stop | null>(null);
  const [tipsData, setTipsData] = useState<StopTipsSuggestion | null>(null);
  const [tipsLoading, setTipsLoading] = useState(false);
  const [routeBusy, setRouteBusy] = useState(false);
  const tipsReqIdRef = useRef(0);

  const openInsertModal = (afterIdx: number) => {
    setNewStopName('');
    setNewStopMode('car');
    setNewStopArrival('');
    setNewStopDeparture('');
    setNewStopNotes('');
    setStopFormError(null);
    setInsertModalAfter(afterIdx);
  };

  const closeInsertModal = () => {
    setInsertModalAfter(null);
    setStopFormError(null);
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  if (!tripState) return null;
  const isClosed = tripState.trip.status === 'closed';

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedStops.findIndex((s) => s.id === active.id);
    const newIndex = orderedStops.findIndex((s) => s.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      await reorderStops(oldIndex, newIndex);
    }
  };

  const handleCreateStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingStop || insertModalAfter === null || !newStopName.trim()) return;
    if (
      newStopArrival &&
      newStopDeparture &&
      new Date(newStopDeparture).getTime() < new Date(newStopArrival).getTime()
    ) {
      setStopFormError('Departure time cannot be earlier than arrival time.');
      return;
    }
    setStopFormError(null);
    setSubmittingStop(true);
    try {
      await addOrInsertStop({
        name: newStopName,
        afterIndex: insertModalAfter,
        modeFromPrevious: insertModalAfter < 0 ? null : newStopMode,
        arrivalAt: newStopArrival || undefined,
        departureAt: newStopDeparture || undefined,
        notes: newStopNotes || undefined,
      });
      setInsertModalAfter(null);
      setNewStopName('');
      setNewStopArrival('');
      setNewStopDeparture('');
      setNewStopNotes('');
    } catch (err) {
      setStopFormError(err instanceof Error ? err.message : 'Could not add stop. Please retry.');
    } finally {
      setSubmittingStop(false);
    }
  };

  const openTips = async (stop: Stop) => {
    const reqId = ++tipsReqIdRef.current;
    setTipsModalStop(stop);
    setTipsLoading(true);
    setTipsData(null);
    const idx = orderedStops.findIndex((s) => s.id === stop.id);
    const prev = idx > 0 ? orderedStops[idx - 1].name : undefined;
    try {
      const tips = await fetchStopTipsWithFallback(stop.name, prev, stop.modeFromPrevious);
      if (tipsReqIdRef.current !== reqId) return;
      setTipsData(tips);
    } finally {
      if (tipsReqIdRef.current === reqId) setTipsLoading(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Top Action Header */}
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
            Multi-Stop Route ({orderedStops.length} stops)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Insert stops anywhere mid-route, change travel mode per leg, or drag to reorder.
          </p>
        </div>

        {!isClosed && (
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={() => openInsertModal(orderedStops.length - 1)}
            className="w-full md:w-auto px-4 py-2.5 rounded-2xl bg-coral-500 hover:bg-coral-600 text-white text-xs font-semibold shadow-glow-coral flex items-center justify-center gap-1.5 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Add / Extend Stop</span>
          </motion.button>
        )}
      </div>

      {/* Route Metrics Summary Strip */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="p-2.5 sm:p-3 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10">
          <div className="text-[10px] font-mono uppercase text-slate-400">Stops</div>
          <div className="text-base font-mono font-bold text-slate-900 dark:text-white">
            {orderedStops.length}
          </div>
        </div>
        <div className="p-2.5 sm:p-3 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10">
          <div className="text-[10px] font-mono uppercase text-slate-400">Travel Legs</div>
          <div className="text-base font-mono font-bold text-coral-500">
            {Math.max(0, orderedStops.length - 1)}
          </div>
        </div>
        <div className="p-2.5 sm:p-3 rounded-2xl glass-card border border-slate-200/80 dark:border-white/10">
          <div className="text-[10px] font-mono uppercase text-slate-400">Planned Stay</div>
          <div className="text-base font-mono font-bold text-calmBlue-500">
            {Math.round(
              orderedStops.reduce((s, st) => s + (st.stayMinutes || 0), 0) / 60
            )}h
          </div>
        </div>
      </div>

      {/* Live Pure-Code Red-Pin & Red-String Route Map */}
      <RoutePinMap
        stops={orderedStops}
        tripName={tripState.trip.name}
        isClosed={isClosed}
        onAddStop={async (name, mode) => {
          await addOrInsertStop({
            name,
            afterIndex: orderedStops.length - 1,
            modeFromPrevious: mode,
          });
        }}
        onRemoveStop={removeStop}
      />

      {/* Timeline */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={orderedStops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {orderedStops.map((stop, idx) => {
              const nextStop = idx + 1 < orderedStops.length ? orderedStops[idx + 1] : null;
              return (
                <React.Fragment key={stop.id}>
                  <SortableStopCard
                    stop={stop}
                    index={idx}
                    totalCount={orderedStops.length}
                    isClosed={isClosed}
                    warnings={routeWarnings[stop.id] ?? []}
                    onMoveUp={() => void reorderStops(idx, idx - 1)}
                    onMoveDown={() => void reorderStops(idx, idx + 1)}
                    onUpdate={updateStop}
                    onDelete={() => void removeStop(stop.id).catch(() => {})}
                    onShowTips={openTips}
                  />

                  {/* Leg Connector + Mode Selector + Explicit Insert-Here Button */}
                  {nextStop && (
                    <div className="pl-5 sm:pl-8 py-1.5 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-coral-400/50 ml-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-mono text-slate-400">
                          {stop.name} → {nextStop.name}:
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {TRAVEL_MODES.map((tm) => {
                            const active = (nextStop.modeFromPrevious ?? 'car') === tm.id;
                            return (
                              <button
                                key={tm.id}
                                type="button"
                                disabled={isClosed || routeBusy}
                                onClick={async () => {
                                  if (active || isClosed || routeBusy) return;
                                  setRouteBusy(true);
                                  try {
                                    await updateStop({ ...nextStop, modeFromPrevious: tm.id });
                                  } catch {
                                    // Error handled/logged cleanly
                                  } finally {
                                    setRouteBusy(false);
                                  }
                                }}
                                title={tm.label}
                                className={`px-2 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 border transition-all ${
                                  active
                                    ? 'bg-coral-500 text-white border-coral-500 shadow-sm'
                                    : 'bg-white/70 dark:bg-obsidian-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10 hover:border-coral-300'
                                }`}
                              >
                                <ModeIcon mode={tm.id} className="w-3 h-3" />
                                <span className="hidden sm:inline">{tm.label.split(' ')[0]}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {!isClosed && (
                        <button
                          type="button"
                          onClick={() => openInsertModal(idx)}
                          className="px-2.5 py-1 rounded-full bg-calmBlue-500/10 hover:bg-calmBlue-500/20 text-calmBlue-600 dark:text-calmBlue-400 text-[11px] font-mono font-semibold flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Insert stop here</span>
                        </button>
                      )}
                    </div>
                  )}

                  {!nextStop && !isClosed && (
                    <div className="pl-5 sm:pl-8 py-2 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-emerald-500/40 ml-4">
                      <span className="text-[11px] font-mono text-slate-400">
                        Continuing past {stop.name}?
                      </span>
                      <button
                        type="button"
                        onClick={() => openInsertModal(idx)}
                        className="px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-mono font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Extend Final Destination</span>
                      </button>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      {/* Insert / Add Stop Modal */}
      <AnimatePresence>
        {insertModalAfter !== null && (
          <ModalPortal>
            <motion.form
              onSubmit={handleCreateStop}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4 relative max-h-[86vh] overflow-y-auto my-auto"
            >
              <button
                type="button"
                onClick={closeInsertModal}
                aria-label="Close stop dialog"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>

              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-coral-500 font-bold">
                  {insertModalAfter < orderedStops.length - 1
                    ? `Inserting After ${orderedStops[insertModalAfter]?.name}`
                    : `Extending Past ${orderedStops[orderedStops.length - 1]?.name}`}
                </span>
                <h3 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
                  {insertModalAfter < orderedStops.length - 1
                    ? 'Insert Route Stop'
                    : 'Extend Final Destination'}
                </h3>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Stop / City Name</label>
                <input
                  autoFocus
                  required
                  type="text"
                  value={newStopName}
                  onChange={(e) => setNewStopName(e.target.value)}
                  placeholder="e.g. Ajmer"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-sm"
                />
              </div>

              {insertModalAfter >= 0 && (
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    Travel Mode from {orderedStops[insertModalAfter]?.name}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {TRAVEL_MODES.map((tm) => (
                      <button
                        key={tm.id}
                        type="button"
                        onClick={() => setNewStopMode(tm.id)}
                        className={`px-3 py-1.5 rounded-full text-xs flex items-center gap-1.5 border ${
                          newStopMode === tm.id
                            ? 'bg-coral-500 text-white border-coral-500'
                            : 'bg-slate-50 dark:bg-obsidian-800 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <ModeIcon mode={tm.id} />
                        <span>{tm.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Planned Arrival
                  </label>
                  <input
                    type="datetime-local"
                    value={newStopArrival}
                    onChange={(e) => setNewStopArrival(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">
                    Planned Departure
                  </label>
                  <input
                    type="datetime-local"
                    value={newStopDeparture}
                    onChange={(e) => setNewStopDeparture(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs font-mono"
                  />
                </div>
              </div>

              <input
                type="text"
                value={newStopNotes}
                onChange={(e) => setNewStopNotes(e.target.value)}
                placeholder="Optional notes (things to do, check-in info)"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200 dark:border-white/10 text-xs"
              />

              {stopFormError && <p className="text-xs text-rose-500 font-medium">{stopFormError}</p>}

              <button
                type="submit"
                disabled={submittingStop}
                className="w-full py-3 rounded-xl bg-coral-500 hover:bg-coral-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-glow-coral"
              >
                {submittingStop ? 'Saving Stop...' : 'Save Stop to Shared Route'}
              </button>
            </motion.form>
          </ModalPortal>
        )}
      </AnimatePresence>

      {/* Optional Stop Tips Modal */}
      <AnimatePresence>
        {tipsModalStop && (
          <ModalPortal>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md p-6 rounded-3xl bg-white dark:bg-obsidian-900 border border-slate-200 dark:border-white/10 shadow-2xl space-y-3 relative max-h-[86vh] overflow-y-auto my-auto"
            >
              <button
                type="button"
                onClick={() => {
                  tipsReqIdRef.current += 1;
                  setTipsModalStop(null);
                  setTipsLoading(false);
                }}
                aria-label="Close stop suggestions dialog"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-amber-500 font-mono text-[11px] font-bold uppercase">
                <Sparkles className="w-4 h-4" />
                <span>Stop Suggestions (Extra)</span>
              </div>
              <h3 className="text-lg font-heading font-bold text-slate-900 dark:text-white">
                {tipsModalStop.name}
              </h3>

              {tipsLoading ? (
                <div className="py-6 text-center text-xs font-mono text-slate-400">
                  Loading stop tips...
                </div>
              ) : tipsData ? (
                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-obsidian-800 border border-slate-200/70 dark:border-white/10">
                    <span className="font-mono text-[10px] uppercase text-slate-400 block">
                      Travel Note
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {tipsData.estimatedTravelNote}
                    </span>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase text-coral-500 font-bold mb-1">
                      Places to Visit
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-700 dark:text-slate-300">
                      {tipsData.placesToVisit.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase text-emerald-500 font-bold mb-1">
                      Local Food to Try
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-700 dark:text-slate-300">
                      {tipsData.localFood.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </motion.div>
          </ModalPortal>
        )}
      </AnimatePresence>
    </div>
  );
};
