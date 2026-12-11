// Step-by-step help guides shown in the customer portal at /app/guides.
// Each step: [title, text, optional [href, button label]].
const GUIDES = [
  {
    slug: 'getting-started', group: 'Start here', title: 'Getting started', time: '5 min',
    intro: 'The quickest route from a tag in the box to customers tapping it.',
    steps: [
      ['Activate your tag', 'Your tag came with a card showing a tag code and an activation code. Enter both to link the tag to your account.', ['/app/claim', 'Activate a tag']],
      ['Make a page', 'Go to Pages and click New page. Pick a page type, such as a Review page, and fill it in. The phone beside the form shows what customers will see as you type.', ['/app/pages/new', 'Create a page']],
      ['Make it look like you', 'Open "Logo, theme and colours" in the editor and choose your logo. It uploads straight away and the page colours match it. Press Save page when you\'re happy.'],
      ['Point your tag at it', 'Under "Tags that open this page", tick your tag and save. Or open the tag in My tags and pick the page under "Choose what it opens".', ['/app/tags', 'Open My tags']],
      ['Connect your reviews', 'Paste your Google and Tripadvisor links so your dashboard shows your rating and review count.', ['/app/reviews', 'Go to Reviews']],
      ['Test it', 'Tap the tag with your own phone. If it opens the right thing, put it out for customers.'],
    ],
  },
  {
    slug: 'activate-a-tag', group: 'Tags', title: 'Activate a new tag', time: '1 min',
    intro: 'Every tag has to be linked to your account before it will work.',
    steps: [
      ['Find your codes', 'Look for the small card that came with the product. It has a 7-character tag code (e.g. 7K3QX9B) and an activation code (e.g. HQ4M-8ZTR).'],
      ['Open Activate a tag', 'Click "Activate a tag" at the top of the Dashboard or My tags.', ['/app/claim', 'Activate a tag']],
      ['Enter both codes', 'Type the tag code and the activation code, then click Activate. Capitals and spaces don\'t matter.'],
      ['Set it up', 'You\'ll land on the tag\'s screen. Follow "Change where a tag goes" to choose what it opens.'],
    ],
    tip: 'If we set your tags up for you, they\'re already on your account and you can skip this guide.',
  },
  {
    slug: 'change-where-a-tag-goes', group: 'Tags', title: 'Change where a tag goes', time: '2 min',
    intro: 'You can change a tag\'s destination as often as you like. The chip itself never needs reprogramming.',
    steps: [
      ['Open the tag', 'Go to My tags and click Edit next to the tag.', ['/app/tags', 'Open My tags']],
      ['Give it a name', 'Open "Rename or switch off" and add a name that\'s just for you, like "Table 4" or "Front desk", so you can tell your tags apart.'],
      ['Pick a destination', 'On the tag\'s screen, choose one of your pages under "Choose what it opens". To send a tag straight to a website, create a "Straight to a link" page first.'],
      ['Save', 'Click Save changes. The next tap goes to the new place straight away.'],
      ['Switch it off if needed', 'In "Rename or switch off", untick "Tag switched on" to pause a tag without losing its settings. Customers will see a polite "not available" page.'],
    ],
  },
  {
    slug: 'organise-your-tags', group: 'Tags', title: 'Find and organise your tags', time: '1 min',
    intro: 'Once you have a few tags, the filters on My tags keep things tidy.',
    steps: [
      ['Filter by type', 'Use the chips at the top of My tags to show only table tags, wall tags, cards, room tags and so on.', ['/app/tags', 'Open My tags']],
      ['Filter by status', 'Live tags are working. "Needs setup" tags don\'t have a destination yet. "Switched off" tags are paused.'],
      ['Fix tags that need setup', 'If you see the yellow "need setting up" banner, click "Show them" and give each one a destination.'],
      ['Check what\'s popular', 'The Taps (30d) column shows how often each tag was tapped in the last 30 days.'],
      ['Not sure which tag is which?', 'Click "Which tag is this?" on My tags, then tap the tag with your phone. Its code and name pop up on screen within a few seconds. Give it a clear name like "Table 4" so you never have to check again.', ['/app/tags/identify', 'Which tag is this?']],
    ],
  },
  {
    slug: 'create-a-page', group: 'Pages', title: 'Create a hosted page', time: '5 min',
    intro: 'Pages are mobile web pages we host for you, so customers see something branded rather than a bare link.',
    steps: [
      ['Choose a page type', 'Go to Pages and click New page. Tap the kind of page you want: Review page, Digital business card, Guest guide or Links page. We give it a name for you, and you can change it at the top of the editor.', ['/app/pages/new', 'Create a page']],
      ['Follow the steps', 'A new page opens as a few short steps: the basics, your logo and look, any extras, then which tags open it. Use Back and Next to move between them, or "Show me everything" to see the whole form at once.'],
      ['Fill in the details', 'Add your wording, links and contact details. For a review page, paste your Google and/or Tripadvisor review links (see "Find your Google review link").'],
      ['Watch the preview', 'The phone beside the form updates as you type, so you can see exactly what customers will see. On a phone, tap Preview at the top to flip between editing and the preview.'],
      ['Add your logo', 'Open "Logo, theme and colours" and choose your logo. It uploads straight away. A PNG with a transparent background looks best.'],
      ['Point a tag at it and save', 'On the last step, tick the tags that should open it, then press Save and go live. Nothing changes for customers until you save. Next time you open the page, you\'ll see the whole editor.', ['/app/pages', 'Open Pages']],
    ],
    tip: 'Shortcut: on a tag\'s screen, "create a new page" makes a page and points that tag at it in one go.',
  },
  {
    slug: 'design-and-branding', group: 'Pages', title: 'Themes, colours and your logo', time: '3 min',
    intro: 'Make your pages match your brand. Everything is in one place in the page editor.',
    steps: [
      ['Open your page', 'Go to Pages and click the page you want to change.', ['/app/pages', 'Open Pages']],
      ['Open "Logo, theme and colours"', 'It\'s under Optional extras in the editor.'],
      ['Add your logo', 'Click Choose logo. It uploads straight away. Leave "Match the page colours to my logo" ticked and we\'ll pick a theme and accent colour from it.'],
      ['Try a theme', 'Choose Classic, Midnight, Clean, Warm or Bold. Once you have a logo, you\'ll also see "Suggested from your logo" options.'],
      ['Fine-tune and save', 'Change the accent colour if you want a different shade. The phone preview updates as you go. Press Save page to make it live.'],
    ],
  },
  {
    slug: 'find-google-review-link', group: 'Pages', title: 'Find your Google review link', time: '2 min',
    intro: 'The link that opens Google\'s "write a review" box for your business, for your review page.',
    steps: [
      ['Easiest way: Reviews', 'If you\'ve connected Google in Reviews, click "Copy review link" there and paste it into your page.', ['/app/reviews', 'Go to Reviews']],
      ['Or from Google', 'On a computer, search Google for your business name while signed in to the Google account that manages it. Your business panel appears at the top.'],
      ['Ask for reviews', 'Click "Ask for reviews" (sometimes "Get more reviews") and copy the link it shows. It usually starts with https://g.page/r/'],
      ['Paste it in', 'Paste the link into the "Google review link" box on your page and save. Tap your tag to check it opens the review box.'],
    ],
    tip: 'Can\'t see "Ask for reviews"? You need to be signed in as an owner or manager of the Google Business Profile. Email us and we\'ll help.',
  },
  {
    slug: 'guest-guide-order', group: 'Pages', title: 'Arrange your guest guide', time: '1 min',
    intro: 'Put the most useful information where guests will see it first.',
    steps: [
      ['Open your guide', 'Go to Pages and click your guest guide.', ['/app/pages', 'Open Pages']],
      ['Move sections', 'Use the ↑ and ↓ arrows on each section (House rules, Heating, Bins and so on) to change the order.'],
      ['Choose where the Wi-Fi shows', 'Under "Where the Wi-Fi shows", pick Near the top or After your sections.'],
      ['Save', 'The preview shows the new order straight away. Press Save page to make it live.'],
    ],
  },
  {
    slug: 'connect-your-reviews', group: 'Reviews', title: 'Connect Google and Tripadvisor', time: '3 min',
    intro: 'Your rating and review count update automatically. You never need to type them in.',
    steps: [
      ['Open Reviews', 'Click Reviews in the menu.', ['/app/reviews', 'Go to Reviews']],
      ['Add your Google link', 'Find your business on Google Maps, tap Share and copy the link. Paste it into the Google box and click Connect Google. Typing "Business name, Town" works too.'],
      ['Add Tripadvisor', 'Open your business on tripadvisor.co.uk, copy the address from your browser and paste it into the Tripadvisor box.'],
      ['Check it found the right place', 'Your business name, rating and review count appear straight away. If it picked the wrong place, click Remove and paste the Share link from Google Maps instead.'],
    ],
    tip: 'The Google box also gives you a "Copy review link" button. That link opens Google\'s write-a-review box directly, so it\'s ideal for your review page.',
  },
  {
    slug: 'understand-your-dashboard', group: 'Reviews', title: 'Understand your dashboard', time: '2 min',
    intro: 'What each number on your Dashboard means.',
    steps: [
      ['Taps', 'How many times your tags were tapped in the last 30 days.', ['/app', 'Open Dashboard']],
      ['Review button clicks', 'How many people pressed a review button on your review page.'],
      ['Tap to review rate', 'The share of taps that led to a review button click. Higher means your page is doing its job.'],
      ['Reviews', 'Your total Google and Tripadvisor reviews, with your average star rating.'],
      ['Reviews card', 'Your current star rating and review count on each connected site.'],
      ['Taps by tag', 'Which tags get the most use, so you know which spots work best.'],
    ],
  },
  {
    slug: 'tapping-tips', group: 'Using tags', title: 'Tapping tips for you and your customers', time: '2 min',
    intro: 'Most modern phones read NFC tags with no app needed.',
    steps: [
      ['iPhone', 'iPhone XS and newer read tags automatically. The screen must be on and unlocked. Hold the top edge of the phone near the tag.'],
      ['Android', 'NFC must be switched on (usually under Settings › Connected devices). Hold the middle of the back of the phone near the tag.'],
      ['Hold, don\'t swipe', 'Hold the phone still on the tag for a second. A notification or the page will pop up.'],
      ['Thick cases', 'Very thick or metal cases can block NFC. Try without the case if a tap doesn\'t register.'],
      ['Placement', 'Avoid sticking tags directly onto metal surfaces. They won\'t read reliably.'],
    ],
  },
  {
    slug: 'billing', group: 'Account', title: 'Your plan and payments', time: '2 min',
    intro: 'See your plan and how many tags it includes, and manage your subscription, card and invoices.',
    steps: [
      ['Open Plan & billing', 'Click the Settings cog at the bottom of the menu, then Plan & billing. You\'ll see your plan, how many of its tags you\'re using, and your payment status.', ['/app/billing', 'Go to Plan & billing']],
      ['Need more tags?', 'If your plan\'s tags are all in use, you can add more there (or email us), and we\'ll post them out.'],
      ['Update your card or download invoices', 'Click "Manage card, invoices & plan" to open the secure Stripe billing page.'],
      ['If a payment fails', 'You\'ll see a banner at the top of your portal. Your tags keep working for 7 days while you update your card.'],
      ['After 7 days unpaid', 'Tags are paused and show a neutral "not available" page. They start working again as soon as payment goes through. Nothing is lost.'],
    ],
  },
  {
    slug: 'your-account', group: 'Account', title: 'Your details and password', time: '1 min',
    intro: 'Keep your contact details and sign-in secure.',
    steps: [
      ['Open Account', 'Click the Settings cog at the bottom of the menu, then Account.', ['/app/account', 'Go to Account']],
      ['Update your details', 'Change your name, business name, phone or email, then save.'],
      ['Change your password', 'Enter your current password and a new one of at least 10 characters.'],
    ],
  },
  {
    slug: 'troubleshooting', group: 'Help', title: 'Something isn\'t working', time: '2 min',
    intro: 'Quick checks before you get in touch.',
    steps: [
      ['Tag opens "not available"', 'The tag may be switched off, or your account may have an unpaid balance. Check My tags and the banner at the top of your portal.', ['/app/tags', 'Open My tags']],
      ['Tag opens the wrong thing', 'Open the tag in My tags and check what it opens, then save again.', ['/app/tags', 'Open My tags']],
      ['My changes aren\'t showing', 'The preview in the editor isn\'t live until you press Save page. Save, then tap the tag again.'],
      ['Nothing happens on tap', 'Check the phone\'s NFC is on (Android) or the screen is unlocked (iPhone), and see "Tapping tips".', ['/app/guides/tapping-tips', 'Tapping tips']],
      ['Review numbers not showing', 'In Reviews, check your Google and Tripadvisor listings show a rating. If one says it couldn\'t find the business, remove it and paste the link again.', ['/app/reviews', 'Go to Reviews']],
      ['Still stuck?', 'Email us at info@whatstappenin.com and we\'ll help.'],
    ],
  },
];
const GROUPS = ['Start here', 'Tags', 'Pages', 'Reviews', 'Using tags', 'Account', 'Help'];
// When customers can't activate tags themselves, tags arrive already linked to their account.
const MANAGED_FIRST_STEP = ['Your tags are already set up', 'We link your tags to your account before they reach you, so there\'s nothing to activate. Need more tags? Email us at info@whatstappenin.com.', ['/app/tags', 'Open My tags']];
const REVIEW_STEPS = ['Connect your reviews', 'Reviews', 'Reviews card', 'Review numbers not showing', 'Easiest way: Reviews'];
function list(selfActivation, reviewsOn = true) {
  const base = reviewsOn ? GUIDES : GUIDES.filter(g => g.slug !== 'connect-your-reviews').map(g => ({ ...g, steps: g.steps.filter(st => !REVIEW_STEPS.includes(st[0])) }));
  if (selfActivation) return base;
  return base.filter(g => g.slug !== 'activate-a-tag').map(g => g.slug === 'getting-started' ? { ...g, steps: [MANAGED_FIRST_STEP, ...g.steps.slice(1)] } : g);
}
module.exports = { GUIDES, GROUPS, list, find: (slug, selfActivation = true, reviewsOn = true) => list(selfActivation, reviewsOn).find(g => g.slug === slug) };
