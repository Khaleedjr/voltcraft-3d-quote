import { useState } from 'react'
import { CheckCircle, Loader2, Plus } from 'lucide-react'
import { CONTACT_EMAIL } from '../utils/contact'

const contactInfo = [
  { label: 'Email', value: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
  { label: 'Phone', value: '+234 903 622 5266', href: 'tel:+2349036225266' },
  { label: 'Website', value: 'voltcraft.org.ng', href: 'https://voltcraft.org.ng' },
  { label: 'Location', value: 'Nigeria' }
]

const businessHours = [
  { day: 'Monday - Friday', hours: '9:00 AM - 6:00 PM' },
  { day: 'Saturday', hours: '10:00 AM - 4:00 PM' },
  { day: 'Sunday', hours: 'Closed' }
]

const faqs = [
  {
    question: 'What file formats do you accept?',
    answer: 'We accept STL, OBJ, and 3MF files. STL is the most common format and is supported by most 3D modeling software.'
  },
  {
    question: 'How long does printing take?',
    answer: 'Print time varies based on model size and complexity. Small items may take 2-4 hours, while larger prints can take 24+ hours. You\'ll get an estimate with your quote.'
  },
  {
    question: 'What is your turnaround time?',
    answer: 'Standard orders are typically completed within 2-5 business days. Express service is available for urgent orders at an additional fee.'
  },
  {
    question: 'Do you ship nationwide?',
    answer: 'Yes! We ship to all states in Nigeria. Shipping costs and times vary by location. Local pickup is also available.'
  },
  {
    question: 'Can you help with 3D design?',
    answer: 'While we primarily offer printing services, we can provide basic design consultation. For complex designs, we can recommend CAD designers.'
  },
  {
    question: 'What payment methods do you accept?',
    answer: 'We accept bank transfers, mobile payments, and cash on pickup. Payment is typically required before printing begins.'
  }
]

const ContactPage = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSubmitted, setIsSubmitted] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmitting(true)
    
    // Simulate form submission
    await new Promise(resolve => setTimeout(resolve, 1500))
    
    console.log('Contact form submitted:', formData)
    setIsSubmitting(false)
    setIsSubmitted(true)
  }

  const field = (key: keyof typeof formData, label: string, placeholder: string, type = 'text') => (
    <div>
      <label htmlFor={`contact-${key}`} className="block mb-2 font-semibold">
        {label}
      </label>
      <input
        id={`contact-${key}`}
        type={type}
        required
        value={formData[key]}
        onChange={(e) => setFormData({ ...formData, [key]: e.target.value })}
        className="field"
        placeholder={placeholder}
      />
    </div>
  )

  return (
    <>
      <section className="golden gold-top">
        <div className="wrap pt-5 lg:pt-8 pb-12 lg:pb-20">
          <h1 className="display-1 enter">Get in Touch</h1>
          <p className="mt-5 lg:mt-8 text-lg lg:text-xl text-muted max-w-[52ch]">
            Have questions about our 3D printing services? We&apos;re here to help. Reach out and we&apos;ll get back to you as soon as possible.
          </p>
          <dl className="mt-10 lg:mt-16 grid lg:grid-cols-2 gap-x-10 gap-y-7 lg:gap-y-10">
            {contactInfo.map(({ label, value, href }) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted">{label}</dt>
                <dd className="mt-1 font-display font-extrabold leading-none text-[clamp(1.5rem,8.2vw,3rem)] lg:text-[clamp(2.5rem,3.9vw,4.25rem)] break-words">
                  {href ? (
                    <a href={href} className="underline-offset-8 decoration-4 hover:underline">
                      {value}
                    </a>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="wrap py-14 lg:py-28 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] gap-x-24 gap-y-14 items-start">
        <div>
          {isSubmitted ? (
            <div className="py-10">
              <CheckCircle className="w-16 h-16 mb-6 text-earth" strokeWidth={1.5} />
              <h2 className="display-2">Message Sent!</h2>
              <p className="mt-4 mb-6 text-lg text-muted">Thank you for reaching out. We&apos;ll get back to you within 24 hours.</p>
              <button
                type="button"
                onClick={() => {
                  setIsSubmitted(false)
                  setFormData({ name: '', email: '', subject: '', message: '' })
                }}
                className="link"
              >
                Send another message
              </button>
            </div>
          ) : (
            <>
              <h2 className="display-2">Send us a message</h2>
              <form onSubmit={handleSubmit} className="mt-7 lg:mt-10 space-y-6">
                <div className="grid md:grid-cols-2 gap-x-5 gap-y-6">
                  {field('name', 'Your Name', 'Your full name')}
                  {field('email', 'Email Address', 'you@example.com', 'email')}
                </div>
                {field('subject', 'Subject', "What's this about?")}
                <div>
                  <label htmlFor="contact-message" className="block mb-2 font-semibold">
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={5}
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    className="field resize-none"
                    placeholder="Tell us more about your project or question..."
                  />
                </div>
                <button type="submit" disabled={isSubmitting} className="btn btn-main w-full sm:w-auto min-h-[64px] sm:px-10">
                  {isSubmitting && <Loader2 className="w-5 h-5 animate-spin" />}
                  {isSubmitting ? 'Sending...' : 'Send Message'}
                </button>
              </form>
            </>
          )}
        </div>

        <div>
          <h2 className="display-2">Business Hours</h2>
          <dl className="mt-6 lg:mt-10 space-y-5">
            {businessHours.map(({ day, hours }) => (
              <div key={day}>
                <dt className="text-muted">{day}</dt>
                <dd className="font-display text-4xl leading-tight font-extrabold">{hours}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="faq" className="golden">
        <div className="wrap py-14 lg:py-28">
          <h2 className="display-2">Frequently Asked Questions</h2>
          <div className="mt-8 lg:mt-14 space-y-1 lg:space-y-2">
            {faqs.map(({ question, answer }) => (
              <details key={question} className="group">
                <summary className="flex items-center justify-between gap-6 py-3 lg:py-4 font-display text-[1.75rem] lg:text-5xl leading-none font-extrabold cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  {question}
                  <Plus className="w-7 h-7 lg:w-10 lg:h-10 shrink-0 transition-transform duration-200 group-open:rotate-45" />
                </summary>
                <p className="pt-1 pb-6 lg:pb-8 text-lg lg:text-xl text-muted max-w-[60ch]">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}

export default ContactPage
