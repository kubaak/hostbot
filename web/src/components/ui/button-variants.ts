import { cva } from 'class-variance-authority';

/** Also used to style links as buttons. */
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-60',
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-foreground hover:bg-primary-hover shadow-sm',
        secondary:
          'border border-stone-300 bg-white text-stone-900 hover:bg-stone-100 shadow-sm',
        ghost: 'text-stone-700 hover:bg-stone-200/60 hover:text-stone-900',
        danger: 'bg-red-700 text-white hover:bg-red-800 shadow-sm',
      },
      size: {
        md: 'h-10 px-4 text-sm',
        sm: 'h-8 px-3 text-sm',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);
