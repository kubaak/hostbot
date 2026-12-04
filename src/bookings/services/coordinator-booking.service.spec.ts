import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { CoordinatorBookingService } from './coordinator-booking.service';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import type { BookingDocument } from '../schemas/booking.schema';

describe('CoordinatorBookingService.validateToken', () => {
  const bookingId = new Types.ObjectId();
  const expiresAt = new Date('2030-01-01T00:00:00.000Z');
  const booking = {
    _id: bookingId,
    coordinatorAccess: { tokenHash: 'hash', expiresAt },
    guestRegistrations: [{ _id: new Types.ObjectId() }],
  } as unknown as BookingDocument;
  const repository = { findByCoordinatorToken: jest.fn() };
  let service: CoordinatorBookingService;

  beforeEach(async () => {
    jest.clearAllMocks();
    repository.findByCoordinatorToken.mockResolvedValue(booking);
    const module = await Test.createTestingModule({
      providers: [
        CoordinatorBookingService,
        { provide: BookingMapper, useValue: {} },
        { provide: BookingRepository, useValue: repository },
        {
          provide: BookingAccessService,
          useValue: { hashToken: () => 'hash' },
        },
      ],
    }).compile();
    service = module.get(CoordinatorBookingService);
  });

  it('returns the authorized booking ID as a string and the coordinator access expiry', async () => {
    const result = await service.validateToken('invitation-token');

    expect(result).toEqual({ bookingId: bookingId.toString(), expiresAt });
    expect(typeof result.bookingId).toBe('string');
    expect(repository.findByCoordinatorToken).toHaveBeenCalledTimes(1);
    expect(repository.findByCoordinatorToken).toHaveBeenCalledWith(
      'hash',
      expect.any(Date),
    );
  });

  it('rejects a token without active access with the uniform 404', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(null);

    await expect(service.validateToken('stale-token')).rejects.toThrow(
      NotFoundException,
    );
  });
});
