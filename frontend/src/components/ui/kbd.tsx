/** A key hint for pointer-and-keyboard screens; phones have no keyboard to press it on. */
export function Kbd({ children }: { children: string }) {
  return (
    <kbd
      aria-hidden
      className="ml-1 hidden min-w-6 items-center justify-center rounded-md border px-1.5 font-sans text-xs font-semibold leading-5 [border-color:color-mix(in_srgb,currentColor_45%,transparent)] lg:inline-flex"
    >
      {children}
    </kbd>
  );
}
