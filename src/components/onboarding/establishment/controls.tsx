import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { MinusSignIcon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useId } from 'react';
import { useTranslations } from 'next-intl';

export function LabeledSwitch({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const switchId = useId();
  return (
    <div className="flex items-center justify-between py-2">
      <Label htmlFor={switchId} className="text-sm font-medium text-app-text-secondary">
        {label}
      </Label>
      <Switch id={switchId} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export function NumberStepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (val: number) => void;
}) {
  const tc = useTranslations('common');
  return (
    <div className="py-1">
      <Label className="text-sm font-medium text-app-text-secondary mb-2 block">{label}</Label>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={`${tc('decrease')} - ${label}`}
          type="button"
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
        >
          <HugeiconsIcon icon={MinusSignIcon} strokeWidth={1.5} className="h-4 w-4" />
        </Button>
        <Input
          type="number"
          aria-label={label}
          value={value}
          onChange={(e) => {
            const val = parseInt(e.target.value, 10);
            if (!isNaN(val) && val >= min && val <= max) {
              onChange(val);
            }
          }}
          className="w-20 text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          min={min}
          max={max}
        />
        <Button
          variant="outline"
          size="icon"
          aria-label={`${tc('increase')} - ${label}`}
          type="button"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
        >
          <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
