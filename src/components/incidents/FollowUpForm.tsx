import { useState } from 'react';
import { Car, ChevronDown, Eye, Lock, Plus, UserRound } from 'lucide-react';
import type { FollowUpInput } from '../../types';
import { cn } from '../../lib/format';
import { Button } from '../ui/Button';
import { Input, Switch, Textarea } from '../ui/Form';

interface FollowUpFormProps {
  officer: boolean;
  onSubmit: (input: FollowUpInput) => Promise<void>;
}

/**
 * Expandable chronological follow-up composer allowing officers, reporters,
 * and neighboring businesses to submit additional suspect appearance, vehicle,
 * movement, or situational details onto an existing incident report.
 */
export default function FollowUpForm({ officer, onSubmit }: FollowUpFormProps) {
  const [open, setOpen] = useState(false);
  const [showVehicle, setShowVehicle] = useState(false);
  const [saving, setSaving] = useState(false);

  const [note, setNote] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [clothingTop, setClothingTop] = useState('');
  const [clothingBottom, setClothingBottom] = useState('');
  const [hair, setHair] = useState('');
  const [build, setBuild] = useState('');
  const [height, setHeight] = useState('');
  const [ageRange, setAgeRange] = useState('');
  const [footwear, setFootwear] = useState('');
  const [distinguishing, setDistinguishing] = useState('');
  const [direction, setDirection] = useState('');
  const [behavior, setBehavior] = useState('');

  const [vColor, setVColor] = useState('');
  const [vMake, setVMake] = useState('');
  const [vModel, setVModel] = useState('');
  const [vPlate, setVPlate] = useState('');
  const [vDirection, setVDirection] = useState('');

  const [weaponsSeen, setWeaponsSeen] = useState(false);
  const [injuries, setInjuries] = useState(false);
  const [internal, setInternal] = useState(false);

  const reset = () => {
    setNote('');
    setLocationNote('');
    setClothingTop('');
    setClothingBottom('');
    setHair('');
    setBuild('');
    setHeight('');
    setAgeRange('');
    setFootwear('');
    setDistinguishing('');
    setDirection('');
    setBehavior('');
    setVColor('');
    setVMake('');
    setVModel('');
    setVPlate('');
    setVDirection('');
    setWeaponsSeen(false);
    setInjuries(false);
    setInternal(false);
    setShowVehicle(false);
  };

  const hasSubject = Boolean(
    clothingTop.trim() ||
      clothingBottom.trim() ||
      hair.trim() ||
      build.trim() ||
      height.trim() ||
      ageRange.trim() ||
      footwear.trim() ||
      distinguishing.trim() ||
      direction.trim() ||
      behavior.trim(),
  );
  const hasVehicle = Boolean(vColor.trim() || vMake.trim() || vModel.trim() || vPlate.trim() || vDirection.trim());
  const canSubmit = Boolean(note.trim() || locationNote.trim() || hasSubject || hasVehicle || weaponsSeen || injuries);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || saving) return;
    setSaving(true);
    try {
      await onSubmit({
        note: note.trim() || undefined,
        locationNote: locationNote.trim() || undefined,
        subject: hasSubject
          ? {
              clothingTop: clothingTop.trim() || undefined,
              clothingBottom: clothingBottom.trim() || undefined,
              hair: hair.trim() || undefined,
              build: build.trim() || undefined,
              height: height.trim() || undefined,
              ageRange: ageRange.trim() || undefined,
              footwear: footwear.trim() || undefined,
              distinguishing: distinguishing.trim() || undefined,
              direction: direction.trim() || undefined,
              behavior: behavior.trim() || undefined,
            }
          : undefined,
        vehicle: hasVehicle
          ? {
              color: vColor.trim() || undefined,
              make: vMake.trim() || undefined,
              model: vModel.trim() || undefined,
              plate: vPlate.trim() || undefined,
              direction: vDirection.trim() || undefined,
            }
          : undefined,
        weaponsSeen: weaponsSeen || undefined,
        injuries: injuries || undefined,
        internal: officer && internal ? true : undefined,
      });
      reset();
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-line-strong bg-surface-2/70 px-3.5 py-2.5 text-left text-[13px] font-semibold text-ink transition-colors hover:border-accent hover:bg-accent-soft/40"
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="h-4 w-4 text-accent-strong" aria-hidden />
          Add follow-up or suspect details
        </span>
        <span className="text-[11px] font-normal text-muted">Clothing · movement · new sighting</span>
      </button>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-xl border border-accent/40 bg-surface-2 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <Eye className="h-4 w-4 text-accent-strong" aria-hidden />
          Add chronological follow-up
        </p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-[12px] font-medium text-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>

      <Textarea
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Additional details observed (e.g. suspect took off hoodie, entered alley behind Beale St)…"
        aria-label="Additional follow-up details"
      />

      <Input
        value={locationNote}
        onChange={(e) => setLocationNote(e.target.value)}
        placeholder="Updated location / cross street (optional)"
        aria-label="Updated location"
      />

      <div className="space-y-2 rounded-lg border border-line bg-surface p-2.5">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
          <UserRound className="h-3.5 w-3.5" aria-hidden /> Suspect appearance &amp; movement (optional)
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input value={clothingTop} onChange={(e) => setClothingTop(e.target.value)} placeholder="Top (jacket, shirt, hoodie…)" />
          <Input value={clothingBottom} onChange={(e) => setClothingBottom(e.target.value)} placeholder="Bottom (jeans, shorts…)" />
          <Input value={hair} onChange={(e) => setHair(e.target.value)} placeholder="Hair, hat, or hood" />
          <Input value={footwear} onChange={(e) => setFootwear(e.target.value)} placeholder="Shoes / footwear" />
          <Input value={height} onChange={(e) => setHeight(e.target.value)} placeholder="Approx. height" />
          <Input value={build} onChange={(e) => setBuild(e.target.value)} placeholder="Build (slim, medium, heavy…)" />
          <Input value={ageRange} onChange={(e) => setAgeRange(e.target.value)} placeholder="Approx. age (20s, 40s…)" />
          <Input value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="Direction of travel" />
        </div>
        <Input
          value={distinguishing}
          onChange={(e) => setDistinguishing(e.target.value)}
          placeholder="Distinguishing features (backpack, tattoo, bicycle, scar…)"
        />
        <Input
          value={behavior}
          onChange={(e) => setBehavior(e.target.value)}
          placeholder="Current behavior / action"
        />
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowVehicle((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted hover:text-ink"
        >
          <Car className="h-3.5 w-3.5" aria-hidden />
          {showVehicle ? 'Hide vehicle details' : 'Add vehicle details'}
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showVehicle && 'rotate-180')} />
        </button>
        {showVehicle && (
          <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-line bg-surface p-2.5 sm:grid-cols-2">
            <Input value={vColor} onChange={(e) => setVColor(e.target.value)} placeholder="Color" />
            <Input value={vMake} onChange={(e) => setVMake(e.target.value)} placeholder="Make (Honda, Ford…)" />
            <Input value={vModel} onChange={(e) => setVModel(e.target.value)} placeholder="Model (Civic, F-150…)" />
            <Input value={vPlate} onChange={(e) => setVPlate(e.target.value)} placeholder="Plate (full or partial)" />
            <Input
              className="sm:col-span-2"
              value={vDirection}
              onChange={(e) => setVDirection(e.target.value)}
              placeholder="Vehicle direction of travel"
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-1 text-[12px]">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink-2">
          <input
            type="checkbox"
            checked={weaponsSeen}
            onChange={(e) => setWeaponsSeen(e.target.checked)}
            className="h-4 w-4 rounded accent-red-600"
          />
          Weapon seen
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink-2">
          <input
            type="checkbox"
            checked={injuries}
            onChange={(e) => setInjuries(e.target.checked)}
            className="h-4 w-4 rounded accent-red-600"
          />
          Injuries
        </label>
        {officer && (
          <label className="inline-flex items-center gap-1.5 text-muted">
            <Switch size="sm" checked={internal} onChange={setInternal} />
            <Lock className="h-3 w-3" aria-hidden />
            Internal only
          </label>
        )}
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={!canSubmit} loading={saving}>
          Add to timeline
        </Button>
      </div>
    </form>
  );
}
