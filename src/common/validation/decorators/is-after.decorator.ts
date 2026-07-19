import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { isDateAfter } from '../../../common/utilities/date.utils';

export function IsAfter(
  relatedProperty: string,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      name: 'isAfter',
      target: target.constructor,
      propertyName: propertyKey.toString(),
      constraints: [relatedProperty],
      options: validationOptions,
      validator: {
        validate(
          value: unknown,
          validationArguments: ValidationArguments,
        ): boolean {
          const [otherProperty] = validationArguments.constraints as [string];

          const object = validationArguments.object as Record<string, unknown>;

          const otherValue = object[otherProperty];

          // Leave requiredness and individual value validation
          // to decorators such as @IsDateString().
          if (
            value === undefined ||
            value === null ||
            otherValue === undefined ||
            otherValue === null
          ) {
            return true;
          }

          if (
            !(typeof value === 'string' || value instanceof Date) ||
            !(typeof otherValue === 'string' || otherValue instanceof Date)
          ) {
            return true;
          }

          return isDateAfter(value, otherValue);
        },

        defaultMessage(validationArguments: ValidationArguments): string {
          const [otherProperty] = validationArguments.constraints as [string];

          return `${validationArguments.property} must be after ${otherProperty}`;
        },
      },
    });
  };
}
