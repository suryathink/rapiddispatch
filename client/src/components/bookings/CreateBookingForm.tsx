import { type FormEvent, useState } from 'react';

import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/toastContext';
import { ApiError, api } from '@/lib/api';
import { HOSPITALS, PRIORITIES, PRIORITY_LABELS, randomHyderabadLocation } from '@/lib/constants';
import { PHONE_LENGTH, nearestArea, phoneDigits, phoneFromPaste } from '@/lib/format';
import { clearPendingBooking, idempotencyKeyFor } from '@/lib/idempotency';
import type { Priority } from '@/types';

import styles from './CreateBookingForm.module.scss';

type FormState = {
  patientName: string;
  phone: string;
  lat: string;
  lng: string;
  destinationHospital: string;
  priority: Priority;
};

const EMPTY_FORM: FormState = {
  patientName: '',
  phone: '',
  lat: '',
  lng: '',
  destinationHospital: '',
  priority: 'urgent',
};

/** API field names (from validation details) → form field names. */
const FIELD_FOR_API: Record<string, keyof FormState> = {
  patientName: 'patientName',
  phone: 'phone',
  pickup: 'lat',
  'pickup.lat': 'lat',
  'pickup.lng': 'lng',
  destinationHospital: 'destinationHospital',
  priority: 'priority',
};

/** '' → undefined so the API reports the field as missing instead of receiving 0. */
function toNumber(value: string): number | undefined {
  return value.trim() === '' ? undefined : Number(value);
}

/** "Near Madhapur" once both coordinates are numbers; the API still decides whether they are in range. */
function areaHint(lat: string, lng: string): string | null {
  const latNumber = toNumber(lat);
  const lngNumber = toNumber(lng);
  if (latNumber === undefined || lngNumber === undefined || Number.isNaN(latNumber) || Number.isNaN(lngNumber)) {
    return null;
  }
  return `Near ${nearestArea(latNumber, lngNumber)}`;
}

type Props = { onCreated: () => void };

/**
 * Shown inside the "New booking" pop-up. Validation is done by the API (one source of truth);
 * its field-level errors are shown under the matching inputs.
 */
export function CreateBookingForm({ onCreated }: Props) {
  const { notify } = useToast();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitting, setSubmitting] = useState(false);

  function update<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function fillRandomLocation() {
    const { lat, lng } = randomHyderabadLocation();
    setForm((current) => ({ ...current, lat: String(lat), lng: String(lng) }));
    setErrors((current) => ({ ...current, lat: undefined, lng: undefined }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setErrors({});
    // Built in a fixed field order: the idempotency fingerprint is computed from this object.
    const input = {
      patientName: form.patientName,
      phone: form.phone,
      pickup: { lat: toNumber(form.lat), lng: toNumber(form.lng) },
      destinationHospital: form.destinationHospital,
      priority: form.priority,
    };
    try {
      // Same booking submitted again (after a lost response, a refresh…) → same key → no duplicate.
      const idempotencyKey = await idempotencyKeyFor(input);
      const { booking, replayed } = await api.createBooking(input, idempotencyKey);
      clearPendingBooking();
      notify(
        'success',
        replayed
          ? `This booking was already created: ${booking.patientName} (#${booking.id}).`
          : `Booking created for ${booking.patientName}.`,
      );
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VALIDATION_ERROR' && err.details.length > 0) {
        const fieldErrors: Partial<Record<keyof FormState, string>> = {};
        for (const { field, issue } of err.details) {
          const formField = FIELD_FOR_API[field];
          if (formField && !fieldErrors[formField]) fieldErrors[formField] = issue;
        }
        setErrors(fieldErrors);
        notify('error', 'Please fix the highlighted fields.');
      } else {
        // A reused key should never happen with this form; start the next attempt with a fresh key.
        if (err instanceof ApiError && err.code === 'IDEMPOTENCY_KEY_REUSED') clearPendingBooking();
        notify('error', err instanceof ApiError ? err.message : 'Could not create the booking.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Shared props for a text input + its error message, wired for screen readers.
  const fieldProps = (field: keyof FormState) => ({
    id: `booking-${field}`,
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `booking-${field}-error` : undefined,
  });
  const errorFor = (field: keyof FormState) =>
    errors[field] && (
      <span id={`booking-${field}-error`} className={styles.error}>
        {errors[field]}
      </span>
    );

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <div className={styles.field}>
        <label htmlFor="booking-patientName">Patient name</label>
        <input
          {...fieldProps('patientName')}
          value={form.patientName}
          onChange={(e) => update('patientName', e.target.value)}
          autoComplete="off"
        />
        {errorFor('patientName')}
      </div>

      <div className={styles.field}>
        <label htmlFor="booking-phone">Phone</label>
        <input
          {...fieldProps('phone')}
          value={form.phone}
          // Digits only, max 10: typing an 11th digit or a letter does nothing.
          onChange={(e) => update('phone', phoneDigits(e.target.value))}
          onPaste={(e) => {
            e.preventDefault();
            update('phone', phoneFromPaste(e.clipboardData.getData('text')));
          }}
          maxLength={PHONE_LENGTH}
          inputMode="numeric"
          placeholder="10 digit mobile"
          autoComplete="off"
        />
        {errorFor('phone')}
      </div>

      <fieldset className={styles.location}>
        <legend>Pickup location</legend>
        <div className={styles.row}>
          <div className={styles.field}>
            <label htmlFor="booking-lat">Latitude</label>
            <input
              {...fieldProps('lat')}
              value={form.lat}
              onChange={(e) => update('lat', e.target.value)}
              inputMode="decimal"
            />
            {errorFor('lat')}
          </div>
          <div className={styles.field}>
            <label htmlFor="booking-lng">Longitude</label>
            <input
              {...fieldProps('lng')}
              value={form.lng}
              onChange={(e) => update('lng', e.target.value)}
              inputMode="decimal"
            />
            {errorFor('lng')}
          </div>
        </div>
        <div className={styles.locationFooter}>
          <Button size="sm" variant="secondary" onClick={fillRandomLocation}>
            Random Hyderabad location
          </Button>
          {areaHint(form.lat, form.lng) && <span className={styles.area}>{areaHint(form.lat, form.lng)}</span>}
        </div>
      </fieldset>

      <div className={styles.field}>
        <label htmlFor="booking-destinationHospital">Destination hospital</label>
        <input
          {...fieldProps('destinationHospital')}
          value={form.destinationHospital}
          onChange={(e) => update('destinationHospital', e.target.value)}
          list="hospital-suggestions"
          autoComplete="off"
        />
        <datalist id="hospital-suggestions">
          {HOSPITALS.map((h) => (
            <option key={h} value={h} />
          ))}
        </datalist>
        {errorFor('destinationHospital')}
      </div>

      <fieldset className={styles.priority}>
        <legend>Priority</legend>
        <div className={styles.segmented}>
          {PRIORITIES.map((p) => (
            <label key={p} data-priority={p} data-checked={form.priority === p || undefined}>
              <input
                type="radio"
                name="priority"
                value={p}
                checked={form.priority === p}
                onChange={() => update('priority', p)}
              />
              {PRIORITY_LABELS[p]}
            </label>
          ))}
        </div>
        {errorFor('priority')}
      </fieldset>

      <Button type="submit" variant="primary" loading={submitting} className={styles.submit}>
        Create booking
      </Button>
    </form>
  );
}
