/* ------------------------------------------------------------------ */
/*  Public clinic information — single source of truth for public UI.  */
/*  Do not place private staff details, admin config, or secrets here. */
/* ------------------------------------------------------------------ */

export const CLINIC_INFO = {
  name: "Dr. Bishnu Acharya Medical Practice",
  doctor: "Dr. Bishnu Acharya",
  specialty: "Ayurvedic General Physician & Family Care",
  address: "New Baneshwor, Kathmandu",
  phone: "+977-9868617515",
  phoneHref: "tel:+9779868617515",
  email: "dr.bishnuacharya.np@gmail.com",
  emailHref: "mailto:dr.bishnuacharya.np@gmail.com",
  hoursDays: "Sunday \u2013 Saturday",
  hoursTime: "9:00\u202fAM \u2013 5:00\u202fPM",
  routes: {
    booking: "/booking",
    specialists: "/specialists",
    shop: "/shop",
  },
  whatsappNumber: "9779868617515",
  whatsappHref:
    "https://wa.me/9779868617515?text=" +
    encodeURIComponent(
      "Hello, I need help with a clinic enquiry from the website."
    ),
} as const;
