// Sample customer emails. Each one exercises a different part of the knowledge base.
export interface Example {
  label: string;
  email: string;
  subject: string;
  message: string;
}

export const EXAMPLES: Example[] = [
  {
    label: "Refund request",
    email: "dana.reyes@example.com",
    subject: "Refund for a lamp I don't need",
    message:
      "Hi, I bought a desk lamp two weeks ago and it turns out I don't need it. It's still in the original box. Can I return it for a refund, and will I have to pay for the return shipping?",
  },
  {
    label: "Lost package",
    email: "sam.okafor@example.com",
    subject: "My order hasn't moved in a week",
    message:
      "Hello, my tracking page hasn't updated for 7 business days now and the package is still not here. What can you do about this?",
  },
  {
    label: "Warranty claim",
    email: "lee.chen@example.com",
    subject: "Speaker stopped turning on",
    message:
      "I bought your speaker 8 months ago and it suddenly won't power on, even when plugged in. I haven't dropped it or got it wet. Is this covered by the warranty, and what happens next?",
  },
  {
    label: "Subscription billing",
    email: "priya.nair@example.com",
    subject: "Cancel before I'm charged again",
    message:
      "My Cloud Storage plan renews on the 28th. If I cancel today, will I still be charged for next month?",
  },
  {
    label: "Not in the policies",
    email: "alex.moreau@example.com",
    subject: "Store visit",
    message:
      "Do you have a physical store in Lagos where I could see the products before buying?",
  },
];
