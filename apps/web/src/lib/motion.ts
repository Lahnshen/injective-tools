// How long things move, for Svelte's transitions (`in:fade={{ duration: ms(150) }}`, `animate:flip`). Those in CSS are
// covered by app.css.

/** The system asks for less motion. */
export const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A duration, or 0 for someone who asked for less motion. */
export const ms = (duration: number) => (still() ? 0 : duration)
