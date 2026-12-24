import type { ReactNode } from 'react'

interface PageHeaderProps {
  title: string
  children?: ReactNode
  /** Name of a picture in /media/objects that stands on the right of the sheet when there is room. */
  picture?: string
}

/** The gold sheet at the top of a page. */
const PageHeader = ({ title, children, picture }: PageHeaderProps) => (
  <section className="golden gold-top relative overflow-hidden">
    <div className="wrap pt-5 lg:pt-8 pb-10 lg:pb-16">
      <h1 className="display-1 enter">{title}</h1>
      {children && <p className="mt-5 lg:mt-8 text-lg lg:text-xl text-muted max-w-[52ch]">{children}</p>}
    </div>
    {picture && (
      <img
        src={`/media/objects/${picture}.webp`}
        alt=""
        width={1000}
        height={1000}
        className="enter-late hidden lg:block absolute right-0 -bottom-[2vw] w-[23vw] max-w-[440px] h-auto"
      />
    )}
  </section>
)

export default PageHeader
