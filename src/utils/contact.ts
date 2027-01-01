export const CONTACT_EMAIL = 'voltcraftrobotics@gmail.com'
export const CONTACT_PHONE = '+234 903 622 5266'
export const WEBSITE = 'voltcraft.org.ng'
const WHATSAPP_NUMBER = '2349036225266'

export const whatsappLink = (message: string): string =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`
