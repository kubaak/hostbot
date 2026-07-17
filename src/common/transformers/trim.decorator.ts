import { Transform } from 'class-transformer';

export interface TrimOptions {
  emptyToUndefined?: boolean;
}

export function Trim(options: TrimOptions = {}): PropertyDecorator {
  return Transform(
    ({ value }) => {
      const input: unknown = value;

      if (typeof input !== 'string') {
        return input;
      }

      const trimmed = input.trim();

      if (options.emptyToUndefined && trimmed.length === 0) {
        return undefined;
      }

      return trimmed;
    },
    {
      toClassOnly: true,
    },
  );
}
