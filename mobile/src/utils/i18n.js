// Lightweight BharathMart Mobile i18n helper supporting English (en) and Hindi (hi)
const DICTIONARY = {
  en: {
    verifiedSeller: 'Verified Seller Account',
    buyerAccount: 'Buyer Account',
    switchToBuyer: 'Switch to Buyer Mode',
    switchToSeller: 'Want to Sell? Switch to Seller Hub',
    yourOrders: 'Your Orders',
    buyAgain: 'Buy Again',
    myRfqs: 'My RFQs',
    securitySessions: 'Active Sessions & Security',
    signOutOthers: 'Sign out other devices',
  },
  hi: {
    verifiedSeller: 'सत्यापित विक्रेता खाता',
    buyerAccount: 'खरीदार खाता',
    switchToBuyer: 'खरीदार मोड में बदलें',
    switchToSeller: 'बेचना चाहते हैं? विक्रेता हब खोलें',
    yourOrders: 'आपके ऑर्डर',
    buyAgain: 'फिर से खरीदें',
    myRfqs: 'मेरे RFQ अनुरोध',
    securitySessions: 'सक्रिय सत्र और सुरक्षा',
    signOutOthers: 'अन्य डिवाइस से साइन आउट करें',
  },
};

let currentLocale = 'en';

export function setMobileLocale(locale) {
  if (locale === 'en' || locale === 'hi') currentLocale = locale;
}

export function getMobileLocale() {
  return currentLocale;
}

export function tMobile(key) {
  return (DICTIONARY[currentLocale] && DICTIONARY[currentLocale][key]) || DICTIONARY.en[key] || key;
}
