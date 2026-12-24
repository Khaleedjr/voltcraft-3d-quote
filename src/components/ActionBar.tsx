import type { ReactNode } from 'react'

/** The next step, kept at the bottom of the screen. Put it last in its section. */
const ActionBar = ({ children }: { children: ReactNode }) => (
  <div className="flip sticky bottom-0 z-30">
    <div className="wrap max-w-none pt-3 lg:pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-4 flex items-center justify-between lg:justify-end gap-4 lg:gap-8">{children}</div>
  </div>
)

export default ActionBar
