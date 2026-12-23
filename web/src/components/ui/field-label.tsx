/**
 * Field label with a "*" after it unless the field is optional. The marker
 * sits outside the <label>, so the label's text stays the field name, and is
 * hidden from screen readers, which announce the control's aria-required.
 */
export function FieldLabel({
  htmlFor,
  label,
  optional,
}: {
  htmlFor: string;
  label: string;
  optional: boolean;
}) {
  return (
    <div className="text-sm font-medium text-stone-800">
      <label htmlFor={htmlFor}>{label}</label>
      {!optional && <RequiredMarker />}
    </div>
  );
}

/**
 * The "*" after a required field's label. Hidden from screen readers, so the
 * control itself must set aria-required.
 */
export function RequiredMarker() {
  return (
    <span aria-hidden="true" className="text-red-700">
      {' '}
      *
    </span>
  );
}
