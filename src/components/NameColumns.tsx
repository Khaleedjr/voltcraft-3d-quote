import type { ReactNode } from 'react'
import { boysNames, girlsNames, type SuggestedName } from '../data/names'

/** White and pink names on the left half and white and black ones on the right, at every screen size. */
const NameColumns = ({ children }: { children: (name: SuggestedName) => ReactNode }) => (
  <div className="grid grid-cols-2">
    {[girlsNames, boysNames].map((names) => (
      <ul key={names[0].slug} className="px-2 sm:px-6 lg:px-10 grid lg:grid-cols-2 content-start gap-x-10 gap-y-7 lg:gap-y-14">
        {names.map((name) => (
          <li key={name.slug}>{children(name)}</li>
        ))}
      </ul>
    ))}
  </div>
)

export default NameColumns
