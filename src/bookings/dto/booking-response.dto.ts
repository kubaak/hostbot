import { BookingStatus } from '../schemas/booking.schema';
import { GuestRegistrationResponseDto } from './guest-response.dto';

export class BookingResponseDto {
  id!: string;
  accommodationId!: string;
  accommodationName!: string;
  externalReference?: string;
  checkIn!: string;
  checkOut!: string;
  status!: BookingStatus;
  guestCount!: number;
  createdAt!: string;
}
export class BookingDetailResponseDto extends BookingResponseDto {
  submittedGuestCount!: number;
  guestRegistrations!: GuestRegistrationResponseDto[];
}

export class CreateBookingResponseDto extends BookingResponseDto {
  coordinatorToken!: string;
}
