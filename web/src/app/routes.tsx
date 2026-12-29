import { Navigate, type RouteObject } from 'react-router';
import { LoadingState } from '@/components/ui/states';
import { AuthLayout } from './layouts/AuthLayout';
import { HostLayout } from './layouts/HostLayout';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';

/** Shared by the browser router and the tests' memory router. */
export const routes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    // Shown while the first lazy route's code loads.
    hydrateFallbackElement: <LoadingState />,
    children: [
      { index: true, element: <Navigate to="/app/bookings" replace /> },
      {
        path: 'coordinator/:bookingId?',
        lazy: async () => ({
          Component: (await import('@/features/coordinator/CoordinatorPage'))
            .CoordinatorPage,
        }),
      },
      {
        path: 'guest/:bookingId?',
        lazy: async () => ({
          Component: (await import('@/features/guest-registration/GuestPage'))
            .GuestPage,
        }),
      },
      {
        element: <AuthLayout />,
        children: [
          {
            path: 'signin',
            lazy: async () => ({
              Component: (await import('@/features/auth/SignInPage'))
                .SignInPage,
            }),
          },
          {
            path: 'signin/google/complete',
            lazy: async () => ({
              Component: (await import('@/features/auth/GoogleCompletePage'))
                .GoogleCompletePage,
            }),
          },
          {
            path: 'signup',
            lazy: async () => ({
              Component: (await import('@/features/auth/SignUpPage'))
                .SignUpPage,
            }),
          },
        ],
      },
      {
        path: 'app',
        element: <HostLayout />,
        children: [
          { index: true, element: <Navigate to="bookings" replace /> },
          {
            path: 'bookings/:bookingId/guests/new',
            lazy: async () => ({
              Component: (
                await import('@/features/guest-registration/HostGuestPage')
              ).HostNewGuestPage,
            }),
          },
          {
            path: 'bookings/:bookingId/guests/:guestId',
            lazy: async () => ({
              Component: (
                await import('@/features/guest-registration/HostGuestPage')
              ).HostGuestPage,
            }),
          },
          {
            path: 'bookings/:bookingId/lead-guest',
            lazy: async () => ({
              Component: (
                await import('@/features/guest-registration/HostGuestPage')
              ).HostLeadGuestPage,
            }),
          },
          {
            path: 'bookings',
            lazy: async () => ({
              Component: (await import('@/features/bookings/BookingsPage'))
                .BookingsPage,
            }),
          },
          {
            path: 'bookings/new',
            lazy: async () => ({
              Component: (await import('@/features/bookings/NewBookingPage'))
                .NewBookingPage,
            }),
          },
          {
            path: 'bookings/:bookingId',
            lazy: async () => ({
              Component: (await import('@/features/bookings/BookingDetailPage'))
                .BookingDetailPage,
            }),
          },
          {
            path: 'accommodations',
            lazy: async () => ({
              Component: (
                await import('@/features/accommodations/AccommodationsPage')
              ).AccommodationsPage,
            }),
          },
          {
            path: 'accommodations/new',
            lazy: async () => ({
              Component: (
                await import('@/features/accommodations/NewAccommodationPage')
              ).NewAccommodationPage,
            }),
          },
          {
            path: 'accommodations/:accommodationId',
            lazy: async () => ({
              Component: (
                await import('@/features/accommodations/AccommodationDetailPage')
              ).AccommodationDetailPage,
            }),
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
