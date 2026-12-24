import type { ReactNode } from 'react'

const CheckoutHeader = ({ children }: { children: ReactNode }) => (
  <section className="golden gold-top">
    <div className="wrap pt-2 lg:pt-4 pb-7 lg:pb-10">
      {children}
      <h1 className="display-2 mt-3">Checkout & Shipping</h1>
    </div>
  </section>
)

export default CheckoutHeader
