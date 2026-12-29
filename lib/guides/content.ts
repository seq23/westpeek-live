// The planning guides served under /guides. Words only; the layout is in app/guides.
// Facts about West Peek on these pages come from app/pricing. Add no claim that page does not support.

export type Seg = string | { b: string } | { href: string; text: string };

export type Block =
  | { t: "h2" | "h3"; c: string }
  | { t: "p"; c: Seg[] }
  | { t: "ul" | "ol"; items: Seg[][] }
  | { t: "table"; head: string[]; rows: Seg[][][] };

export type Guide = {
  slug: string;
  title: string;
  description: string;
  h1: string;
  blurb: string;
  answer: Seg[];
  facts: [string, string][];
  body: Block[];
  related: string[];
};

export const SITE = "https://westpeek.live";

export const HUB_GROUPS: { title: string; intro: string; slugs: string[] }[] = [
  {
    title: "Plan it",
    intro: "Decide what you are running, on what, and whether to run it yourselves.",
    slugs: [
      "what-is-virtual-event-production",
      "virtual-event-planning-checklist",
      "how-to-choose-a-virtual-event-platform",
      "hybrid-event-platforms",
      "in-house-vs-agency-event-production",
    ],
  },
  {
    title: "Price it",
    intro: "What production costs, in numbers, and what moves a job inside a band.",
    slugs: ["event-production-cost", "webinar-production", "hybrid-event-production", "virtual-summit-production"],
  },
  {
    title: "Run it",
    intro: "How the show itself runs: hosting, managing, the run of show, rehearsal and backup.",
    slugs: ["how-to-host-a-virtual-event", "virtual-event-management", "run-of-show", "virtual-event-rehearsal-and-backup"],
  },
];

export const GUIDES: Guide[] = [
 {
  "slug": "what-is-virtual-event-production",
  "title": "What is virtual event production?",
  "description": "Virtual event production is the crew and preparation that keep an online event running without the audience noticing. What it covers, who does what, and when you need it.",
  "h1": "What is virtual event production?",
  "blurb": "The crew, the preparation and the roles behind an online event that runs smoothly.",
  "answer": [
   "Virtual event production is the work of running an online event so that the audience never sees the machinery: a producer who owns the schedule, a technical director who owns the stream, and a host who owns the room. It is separate from the platform, which is only the tool those people use."
  ],
  "facts": [
   [
    "Price",
    "Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Larger events are planned across about eight weeks; a single webinar can be set up much faster."
   ],
   [
    "Staffing",
    "Roles to cover: host, producer and technical director. Add a Q&A moderator and a chat watcher once the audience can ask questions live."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What production covers"
   },
   {
    "t": "p",
    "c": [
     "An online event has three stretches, and production sits in all of them. Before the day, someone builds the run of show, configures the platform, collects slides and videos, and gets every speaker through a rehearsal. On the day, a small crew keeps the clock, the audio, the cameras, the chat and the questions moving. Afterward, someone delivers the recording, closes out the platform and hands over what you need to follow up with attendees."
    ]
   },
   {
    "t": "p",
    "c": [
     "The test of good production is that nothing happens. Nobody asks whether you can hear them, a video starts when it should, and a late speaker is covered before the audience notices the gap."
    ]
   },
   {
    "t": "h2",
    "c": "Production, platform and host are three different things"
   },
   {
    "t": "table",
    "head": [
     "Piece",
     "The question it answers",
     "Who owns it"
    ],
    "rows": [
     [
      [
       {
        "b": "Platform"
       }
      ],
      [
       "Where does the audience watch and interact?"
      ],
      [
       "A software product you license or already hold."
      ]
     ],
     [
      [
       {
        "b": "Host"
       }
      ],
      [
       "Who speaks to the audience and keeps the conversation moving?"
      ],
      [
       "A person on camera, often from your organization."
      ]
     ],
     [
      [
       {
        "b": "Production"
       }
      ],
      [
       "Who makes sure every moment starts, ends and recovers on time?"
      ],
      [
       "A producer and technical director working from one shared run of show."
      ]
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "A failed online event can have a capable platform and a capable host. What was missing was the third row: nobody was responsible for the whole show at once."
    ]
   },
   {
    "t": "h2",
    "c": "The roles on a typical show"
   },
   {
    "t": "ul",
    "items": [
     [
      {
       "b": "Host."
      },
      " The face of the event. Introduces speakers, bridges between segments, and keeps energy up."
     ],
     [
      {
       "b": "Producer."
      },
      " Holds the run of show and the clock, and tells everyone else what is next."
     ],
     [
      {
       "b": "Technical director."
      },
      " Runs the stream, switches sources and watches audio and video health."
     ],
     [
      {
       "b": "Q&A moderator."
      },
      " Sorts incoming questions and passes the strongest ones to the host."
     ],
     [
      {
       "b": "Chat watcher."
      },
      " Answers logistics in the chat and flags anything that needs a human."
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "A small webinar can combine some of these. A summit cannot, because the producer is busy managing the schedule and cannot also fix a speaker's microphone."
    ]
   },
   {
    "t": "h2",
    "c": "When you can run it yourself, and when you should not"
   },
   {
    "t": "p",
    "c": [
     "If it is one session, one presenter, a platform your team already knows and a forgiving audience, you can often run it internally. Bring in production when a failure would cost you something real: a paying audience, a board, a funder, a sponsor, or a speaker who will not return if the first attempt goes badly. Also bring it in when the event has more than one room, track or time zone, because coordination is where internal teams run out of hands."
    ]
   },
   {
    "t": "p",
    "c": [
     "The comparison is laid out in ",
     {
      "href": "/guides/in-house-vs-agency-event-production",
      "text": "in-house versus agency production"
     },
     ", and prices are in the ",
     {
      "href": "/guides/event-production-cost",
      "text": "cost guide"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "Three questions to ask any producer"
   },
   {
    "t": "ol",
    "items": [
     [
      "Who is on the crew on the day, by role, and are they the people I meet beforehand?"
     ],
     [
      "What is the plan if the platform or a speaker's connection fails, and who executes it?"
     ],
     [
      "Will you rehearse every speaker, and on the platform we will actually use?"
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "An answer that stays vague on any of the three is worth noticing before you sign."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "A development or program event often has volunteers or staff on camera for the first time. Production time goes into coaching, and the budget is usually a fixed grant or sponsor line."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "An annual meeting or member webinar has many speakers, a hard agenda and members who notice every stumble. Producer capacity matters more than camera quality."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Internal town halls and customer events usually have executives who are used to being polished. The risk is not skill but unfamiliarity with the platform, so rehearsal is where the time goes."
    ]
   }
  ],
  "related": [
   "event-production-cost",
   "virtual-event-planning-checklist",
   "how-to-host-a-virtual-event"
  ]
 },
 {
  "slug": "virtual-event-planning-checklist",
  "title": "What should be on a virtual event planning checklist?",
  "description": "A virtual event planning checklist by timeline: what to settle at eight weeks, four weeks, one week and on the day.",
  "h1": "What should be on a virtual event planning checklist?",
  "blurb": "What to settle at eight weeks, four weeks, one week and on the day.",
  "answer": [
   "A good checklist is organised by time, not by topic: decide the goal and format at eight weeks, lock the platform and speakers at four, rehearse at one, and run a short list on the day. Late decisions are what cause trouble."
  ],
  "facts": [
   [
    "Price",
    "The checklist costs nothing to use; production is $2,500 to $7,500 for a webinar and $10,000 to $50,000 and up for a summit (directional, not a quote)."
   ],
   [
    "Timeline",
    "Eight weeks for a large event, four for a small one, and a hard date for the platform at four weeks out."
   ],
   [
    "Staffing",
    "One person owning the checklist, with a producer joining at four weeks."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "Eight weeks out: decide what the event is"
   },
   {
    "t": "ul",
    "items": [
     [
      "One sentence on what a successful event looks like for the audience."
     ],
     [
      "Format: webinar, summit, conference or hybrid, and the date."
     ],
     [
      "Budget, including platform fees, which are usually separate."
     ],
     [
      "A shortlist of speakers and a named person who confirms them."
     ],
     [
      "Who owns registration, communications and the run of show."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Four weeks out: lock it"
   },
   {
    "t": "ul",
    "items": [
     [
      "Platform chosen and not changed after this point."
     ],
     [
      "Speakers confirmed, with rehearsal dates in their calendars."
     ],
     [
      "First draft of the run of show, with timings."
     ],
     [
      "Registration page live and the first reminder drafted."
     ],
     [
      "A decision on what happens if something fails, and who decides."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "One week out: prove it"
   },
   {
    "t": "ul",
    "items": [
     [
      "Every speaker rehearsed on the platform, with slides and video loaded."
     ],
     [
      "Final run of show circulated to everyone with a role."
     ],
     [
      "Reminder emails scheduled; a plan for a late-joiner email."
     ],
     [
      "Backup contact numbers exchanged between producer, host and speakers."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "On the day"
   },
   {
    "t": "ul",
    "items": [
     [
      "Crew online early; speakers backstage before the opening."
     ],
     [
      "Last audio and video check with each speaker."
     ],
     [
      "Recording started before the opening."
     ],
     [
      "One person watching the clock and one watching the chat."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "After"
   },
   {
    "t": "ul",
    "items": [
     [
      "Send the recording and a thank-you the same day."
     ],
     [
      "Export questions you could not reach and assign answers."
     ],
     [
      "A fifteen-minute review the next day while memory is fresh."
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "A downloadable run of show to pair with this list is on the ",
     {
      "href": "/guides/run-of-show",
      "text": "run of show guide"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Volunteers often carry the checklist. Keep it short, and give each item a named owner rather than a team."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Associations should add member communications and any voting or credit tracking at eight weeks, not four."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate teams should start the security and IT review at eight weeks, since it sometimes constrains the platform."
    ]
   }
  ],
  "related": [
   "run-of-show",
   "how-to-host-a-virtual-event",
   "how-to-choose-a-virtual-event-platform"
  ]
 },
 {
  "slug": "how-to-choose-a-virtual-event-platform",
  "title": "How do I choose a virtual event platform?",
  "description": "How to choose a virtual event platform: the questions that matter, a simple comparison method, and when to change tools, written by a production company.",
  "h1": "How do I choose a virtual event platform?",
  "blurb": "Seven questions that decide which platform fits, and what to ask before you commit.",
  "answer": [
   "Choose the platform by the moments your event cannot lose, such as live questions, breakout rooms, registration or a recording, rather than by the longest feature list. Then confirm that the people running it have used it under pressure, because the tool matters less than the crew."
  ],
  "facts": [
   [
    "Price",
    "Platform licenses are usually separate from production, so check them against our bands: Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Decide at least four weeks before the show; switching later is costly."
   ],
   [
    "Staffing",
    "The platform is run by a technical director; one more person watches chat and questions."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "Start with the moments you cannot lose"
   },
   {
    "t": "p",
    "c": [
     "List the three or four things that would make the event a failure if they broke. For a member meeting it may be a live vote. For a fundraiser it may be a donation prompt. For a training it may be breakout rooms and a clean recording. Choose the platform that makes those moments simple, and ignore features that serve no moment on your list."
    ]
   },
   {
    "t": "h2",
    "c": "If you are comparing Hopin alternatives"
   },
   {
    "t": "p",
    "c": [
     "RingCentral Events is the successor to Hopin Events following the 2023 acquisition, as RingCentral explains on ",
     {
      "href": "https://www.ringcentral.com/pricing/events",
      "text": "its Events product page"
     },
     ". If you used Hopin for several tracks, networking and sponsor areas, make those needs part of your comparison. Ask whether you are buying a platform for your own producers to operate, or a production service that runs the event for you. Test the attendee journey before you decide."
    ]
   },
   {
    "t": "h2",
    "c": "Seven questions that sort the field"
   },
   {
    "t": "ol",
    "items": [
     [
      {
       "b": "How many people attend, and how many speak?"
      },
      " Some tools handle a big audience and few speakers well. Others are built for discussion and strain at scale."
     ],
     [
      {
       "b": "Do attendees need an account or an app?"
      },
      " Every extra step loses people, especially on a work laptop with restrictions."
     ],
     [
      {
       "b": "Is the session one room or several?"
      },
      " Parallel tracks need a lobby and moving between rooms that behave."
     ],
     [
      {
       "b": "Who needs to talk back?"
      },
      " Chat, Q&A, polls and open microphones are different features with different moderation load."
     ],
     [
      {
       "b": "What must you keep afterward?"
      },
      " A recording, a transcript, a registrant list and a chat export may not all be included."
     ],
     [
      {
       "b": "What does your audience's IT allow?"
      },
      " Corporate networks and school districts block some tools outright."
     ],
     [
      {
       "b": "Does your team already hold a license?"
      },
      " If so, the safest choice is often the one you already own, run well."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Avoid switching platforms late"
   },
   {
    "t": "p",
    "c": [
     "A platform your speakers have already seen is worth more than one with a nicer feature. Close to the event, the cost of retraining speakers, rebuilding the show and re-testing every transition can outweigh the gain. If the current choice is truly failing, say so early; if it is merely imperfect, run it well."
    ]
   },
   {
    "t": "h2",
    "c": "Questions to put to the vendor"
   },
   {
    "t": "p",
    "c": [
     "Ask what happens when a speaker's connection drops, whether you can test with a real event link ahead of time, and how support reaches you on the day. A support page that is only an email form is not live support."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Many attendees are on school or hospital networks and older devices. Choose the simplest join path and confirm it works from a locked-down browser before you commit."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Members expect a login they already have. Check whether the platform can use your existing member list, and who handles registration problems on the day."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Security review often decides the platform before features do. Ask your IT team early, and plan for attendees who cannot install anything."
    ]
   }
  ],
  "related": [
   "hybrid-event-platforms",
   "virtual-event-planning-checklist",
   "virtual-event-rehearsal-and-backup"
  ]
 },
 {
  "slug": "hybrid-event-platforms",
  "title": "What do I need in a hybrid event platform?",
  "description": "What a hybrid event platform needs to do when some of your audience is in the room and some is online, and how to judge one before you commit.",
  "h1": "What do I need in a hybrid event platform?",
  "blurb": "What changes when some people are in the room and some are online.",
  "answer": [
   "A hybrid event platform has to treat the remote audience as a real audience, with its own sound, questions and host, rather than a camera pointed at a stage. The tool matters less than whether the room and the remote viewers can hear and answer each other."
  ],
  "facts": [
   [
    "Price",
    "Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Settle the platform and the venue setup together at least six to eight weeks out."
   ],
   [
    "Staffing",
    "Everything a virtual event needs, plus someone dedicated to the remote audience while the host works the room."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "The platform has two jobs now"
   },
   {
    "t": "p",
    "c": [
     "A fully virtual event asks the platform to carry everything. A hybrid event asks it to carry the remote half while the room does its own thing, and then to join the two. That joining is where problems appear: the room cannot hear a remote question, the remote audience hears an echo, or a speaker answers the people in front of them and forgets the screen."
    ]
   },
   {
    "t": "h2",
    "c": "What to look for"
   },
   {
    "t": "ul",
    "items": [
     [
      {
       "b": "Remote questions that reach the stage."
      },
      " Someone has to see them and read them out. Check how questions are collected and who sees them."
     ],
     [
      {
       "b": "Room audio into the stream."
      },
      " A mixed feed from the venue sound system beats a laptop microphone. Ask what the platform accepts as an audio and video source."
     ],
     [
      {
       "b": "Remote speakers on the screens."
      },
      " A remote presenter needs a way to appear in the room and be heard there."
     ],
     [
      {
       "b": "A single recording."
      },
      " Confirm what you get afterward and whether room and remote are captured together."
     ],
     [
      {
       "b": "A path for the in-room audience."
      },
      " If they will also use the app for polls or chat, make sure venue Wi-Fi can take it."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Common ways a hybrid event goes wrong"
   },
   {
    "t": "table",
    "head": [
     "What goes wrong",
     "Why",
     "The fix"
    ],
    "rows": [
     [
      [
       {
        "b": "Remote viewers hear an echo"
       }
      ],
      [
       "A speaker in the room is also logged in on a laptop."
      ],
      [
       "One audio path per person, agreed in rehearsal."
      ]
     ],
     [
      [
       {
        "b": "Remote questions never get asked"
       }
      ],
      [
       "The host is busy with the room."
      ],
      [
       "A named person owns the remote audience."
      ]
     ],
     [
      [
       {
        "b": "A remote speaker feels like an afterthought"
       }
      ],
      [
       "No screen or speaker for them in the room."
      ],
      [
       "Place them in the run of show as a full guest."
      ]
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Test the real thing, in the real room"
   },
   {
    "t": "p",
    "c": [
     "A demo account tells you about software. It does not tell you about the venue's network, the ceiling microphones or where the camera can stand. Ask for a technical walkthrough at the venue and a rehearsal of every cross-talk moment, such as a remote question or a remote speaker joining a panel in the room."
    ]
   },
   {
    "t": "p",
    "c": [
     "For how this changes the crew and the price, see ",
     {
      "href": "/guides/hybrid-event-production",
      "text": "hybrid event production"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Hybrid is often a cost decision: a local gathering with a remote option for people who cannot travel. Pick the simplest venue setup that gives remote viewers a proper audio feed."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "A conference hall with sessions to stream is the usual case. Decide which sessions go to the remote audience, since streaming everything multiplies the crew."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Executive events usually have a small room and a larger remote audience. The remote half is the main audience, so plan for it like one."
    ]
   }
  ],
  "related": [
   "hybrid-event-production",
   "how-to-choose-a-virtual-event-platform",
   "virtual-summit-production"
  ]
 },
 {
  "slug": "how-to-host-a-virtual-event",
  "title": "How do I host a virtual event?",
  "description": "How to host a virtual event: the host's job before and during the show, how to handle questions and silence, and what to hand to a producer.",
  "h1": "How do I host a virtual event?",
  "blurb": "What the host does before and during an online event, and what to hand to others.",
  "answer": [
   "The host is the voice of the event: they open it, introduce each speaker, bridge between segments and keep the audience oriented. A good host does not also run the technology, which is why there should be a producer working alongside them."
  ],
  "facts": [
   [
    "Price",
    "Hosting it yourself costs only your time; a produced webinar is $2,500 to $7,500 (directional, not a quote)."
   ],
   [
    "Timeline",
    "Prepare over a week: script the openings, learn the platform and run one rehearsal."
   ],
   [
    "Staffing",
    "One host, plus a producer and a chat watcher so the host can focus on the audience."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What the host actually does"
   },
   {
    "t": "p",
    "c": [
     "Welcome people and say what will happen. Tell them how to ask questions and where to find help. Introduce each speaker in a sentence that makes the audience want to listen. Cover any gap with calm, useful words. Close the event and say what happens next."
    ]
   },
   {
    "t": "h2",
    "c": "Before the event"
   },
   {
    "t": "ul",
    "items": [
     [
      "Write a short script for the opening, each handoff and the close. Not every word, just the sentences you cannot afford to improvise."
     ],
     [
      "Learn the platform from the host's seat: where the questions appear, how to bring a speaker on, how to mute."
     ],
     [
      "Meet each speaker once, so the introduction can mention something true about them."
     ],
     [
      "Agree with the producer on a signal for \"stretch\", \"wrap up\" and \"problem\"."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "During the event"
   },
   {
    "t": "ul",
    "items": [
     [
      "Look at the camera, not the screen with the faces."
     ],
     [
      "Speak slightly slower than in person; audio compresses and delays."
     ],
     [
      "Read questions aloud, with the name if the asker agrees, before the speaker answers."
     ],
     [
      "When something fails, say so in one calm sentence and tell people what happens next."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Silence and delays"
   },
   {
    "t": "p",
    "c": [
     "A pause that feels fine in a room feels like a failure online. If a speaker is late or a video does not start, have a bridge ready: a question for the audience, a summary of the last point, or a short poll. The producer tells you how long the gap will be so that you can pick the right one."
    ]
   },
   {
    "t": "h2",
    "c": "What to hand to someone else"
   },
   {
    "t": "p",
    "c": [
     "Anything technical, the clock, the chat and the question list. A host who is also running the stream cannot give the audience attention. If you are the only person available, keep the format simple: fewer speakers, no live video clips and a single poll at most."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Nonprofit hosts are often a staff member who knows the donors personally. That warmth is the asset; the script only keeps it on time."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Association hosts are often volunteer members. Rehearse with them on the platform, since they run it once a year."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate hosts are often experienced presenters. Their risk is overconfidence about the platform, so rehearse the mechanics, not the words."
    ]
   }
  ],
  "related": [
   "virtual-event-management",
   "webinar-production",
   "virtual-event-planning-checklist"
  ]
 },
 {
  "slug": "virtual-event-management",
  "title": "What does virtual event management involve?",
  "description": "What virtual event management involves from first decision to follow-up: the jobs, who owns them and where managers and producers hand over to each other.",
  "h1": "What does virtual event management involve?",
  "blurb": "The work of managing an online event from first decision to follow-up.",
  "answer": [
   "Virtual event management is the project work around an online event: the goal, the budget, the speakers, the registration, the communications and the follow-up. Production is the live show inside it, and the two go well when one named person owns each."
  ],
  "facts": [
   [
    "Price",
    "Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "A larger event is managed across eight weeks or more; a webinar needs less."
   ],
   [
    "Staffing",
    "A manager who owns the plan, and a producer who owns the show; for small events these can be one person."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "Management and production are different jobs"
   },
   {
    "t": "table",
    "head": [
     "Job",
     "Managing the event",
     "Producing the show"
    ],
    "rows": [
     [
      [
       {
        "b": "Focus"
       }
      ],
      [
       "Goal, budget, people and timeline."
      ],
      [
       "The live run: clock, audio, video, handoffs."
      ]
     ],
     [
      [
       {
        "b": "Peak workload"
       }
      ],
      [
       "In the weeks before."
      ],
      [
       "On the day and in rehearsal."
      ]
     ],
     [
      [
       {
        "b": "Typical owner"
       }
      ],
      [
       "Someone on your team."
      ],
      [
       "A producer and a technical director."
      ]
     ],
     [
      [
       {
        "b": "Failure looks like"
       }
      ],
      [
       "Speakers unconfirmed, nobody emailed."
      ],
      [
       "A late start, a muted microphone, dead air."
      ]
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "Trouble starts when the manager is also expected to run the show, or the producer is expected to chase speakers. Both are full jobs on a large event."
    ]
   },
   {
    "t": "h2",
    "c": "The management workstreams"
   },
   {
    "t": "ol",
    "items": [
     [
      {
       "b": "Goal and format."
      },
      " One sentence on what the event is for and what the audience should do afterward."
     ],
     [
      {
       "b": "Budget."
      },
      " Production, platform, any venue, promotion and a contingency line."
     ],
     [
      {
       "b": "Speakers."
      },
      " Invitation, confirmation, biography, slides and rehearsal booking, each with a deadline."
     ],
     [
      {
       "b": "Registration and communications."
      },
      " The page, the confirmation, reminders and the day-of join instructions."
     ],
     [
      {
       "b": "Accessibility."
      },
      " Captions, a readable slide style and a way to ask for help."
     ],
     [
      {
       "b": "Follow-up."
      },
      " Recording, thank-you, questions not answered and a note to non-attendees."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "The handover to production"
   },
   {
    "t": "p",
    "c": [
     "The manager hands the producer a run of show draft, a confirmed speaker list, the platform details and the answers to the seven questions on our ",
     {
      "href": "/guides/event-production-cost",
      "text": "cost guide"
     },
     ". In return the producer gives the manager a rehearsal schedule and a single list of anything still open."
    ]
   },
   {
    "t": "h2",
    "c": "A weekly rhythm that works"
   },
   {
    "t": "p",
    "c": [
     "One short meeting a week with the same list: speakers confirmed, slides received, rehearsal booked, communications sent. In the last week it becomes daily and ten minutes long. The list is the product, not the meeting."
    ]
   },
   {
    "t": "h2",
    "c": "What to measure"
   },
   {
    "t": "p",
    "c": [
     "Keep it to a few things you will act on: registrations against your goal, the join rate on the day, how long people stayed, and the questions you could not answer. Use them to decide whether to run it again, not to prove the event happened."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Nonprofit event managers are often also the fundraiser. Protect time for the rehearsal; it is the first thing to be cut and the last thing you will regret cutting."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Association managers carry member communications and credit tracking. Write those into the plan as their own workstreams."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate managers usually have a communications team and a legal review. Book both at eight weeks so they are not on the critical path at week one."
    ]
   }
  ],
  "related": [
   "virtual-event-planning-checklist",
   "run-of-show",
   "what-is-virtual-event-production"
  ]
 },
 {
  "slug": "event-production-cost",
  "title": "How much does event production cost?",
  "description": "Our published price bands for event production: $2,500 to $7,500 for moderated webinars and $10,000 to $50,000 and up for summits and hybrid events, plus what moves a job.",
  "h1": "How much does event production cost?",
  "blurb": "Our two published price bands and the six things that move a job inside one.",
  "answer": [
   "A moderated webinar costs $2,500 to $7,500 (directional, not a quote), and a summit, conference or hybrid event starts at $10,000 and runs to $50,000 and up. Where a job lands inside a band depends on six things you can answer before anyone has seen a run of show."
  ],
  "facts": [
   [
    "Price",
    "Webinar with a moderator, $2,500 to $7,500 (directional, not a quote); summit, conference or hybrid event, $10,000 to $50,000 and up."
   ],
   [
    "Timeline",
    "Send the details at eight weeks out for a large event."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "The two bands"
   },
   {
    "t": "table",
    "head": [
     "Category",
     "Published range",
     "What puts a job here"
    ],
    "rows": [
     [
      [
       {
        "b": "One moderated webinar"
       }
      ],
      [
       "$2,500 to $7,500"
      ],
      [
       "One session, a host and a few speakers, one room, a remote audience."
      ]
     ],
     [
      [
       {
        "b": "Summit, conference or hybrid event"
       }
      ],
      [
       "$10,000 to $50,000 and up"
      ],
      [
       "An in-room audience, parallel tracks, an agenda that runs a day or more, or a backup stream."
      ]
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "These are our published bands. They describe the range a job falls into, not the final figure."
    ]
   },
   {
    "t": "h2",
    "c": "The six things that move a job inside a band"
   },
   {
    "t": "ol",
    "items": [
     [
      {
       "b": "Speaker count."
      },
      " Every speaker needs checking, rehearsing and covering if they fail."
     ],
     [
      {
       "b": "Rehearsal depth."
      },
      " One group run is cheap. A rehearsal for every speaker costs crew time and scheduling effort."
     ],
     [
      {
       "b": "One event or a series."
      },
      " A series spreads setup across sessions, but each session still needs a crew."
     ],
     [
      {
       "b": "Backup."
      },
      " A second stream and a standby person add cost and remove the risk of a total outage."
     ],
     [
      {
       "b": "An in-room audience."
      },
      " A room adds a venue, a camera crew and audio, and moves the job into the upper band."
     ],
     [
      {
       "b": "Parallel tracks."
      },
      " Two things at once is not one job twice; it is two productions plus the coordination between them."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "The seven answers that place a job"
   },
   {
    "t": "p",
    "c": [
     "Send these and we can name the band and a position inside it: the type of event, the target date, the expected audience size, the number of speakers, whether it is single or a series, the platform you already hold, and the moments that must not fail."
    ]
   },
   {
    "t": "h2",
    "c": "If the budget is fixed"
   },
   {
    "t": "p",
    "c": [
     "Protect, in this order, rehearsal, audio, backup and then visual polish. The first two prevent the failures an audience remembers. Polish is the last thing anyone will miss."
    ]
   },
   {
    "t": "h2",
    "c": "What the bands do not include"
   },
   {
    "t": "p",
    "c": [
     "Platform licenses you do not already hold, paid promotion, speaker fees, and travel for an in-room component are not included."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Grant or sponsor-funded events often have a fixed number. Tell us the number up front."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Sessions in parallel and member voting add production work. If the budget is tight, ask about a smaller number of well-run tracks."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "The webinar band fits a moderated internal session with a few speakers."
    ]
   }
  ],
  "related": [
   "webinar-production",
   "in-house-vs-agency-event-production",
   "hybrid-event-production"
  ]
 },
 {
  "slug": "in-house-vs-agency-event-production",
  "title": "Should we produce our event in-house or hire an agency?",
  "description": "In-house or agency event production: a plain comparison of cost, risk and staffing, including when doing it yourselves is the right answer.",
  "h1": "Should we produce our event in-house or hire an agency?",
  "blurb": "A plain comparison, including the cases where doing it yourselves is the right answer.",
  "answer": [
   "Run it in-house when the event is small, the platform is familiar and a failure would only cost you a little. Hire a production company when the audience, the speakers or the stakes are large enough that one failure would be remembered."
  ],
  "facts": [
   [
    "Price",
    "Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Decide at about eight weeks out."
   ],
   [
    "Staffing",
    "In-house needs at least a producer and a technical director who are not also speaking or hosting."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What in-house really costs"
   },
   {
    "t": "p",
    "c": [
     "The visible cost is a platform license and some staff time. The hidden cost is that the people who run the event are the people who also do their regular jobs, and a live event takes the week before it and the day itself. Add the cost of an event that goes wrong, such as a lost sponsor, a speaker who will not return or a team that does not want to try again."
    ]
   },
   {
    "t": "h2",
    "c": "Side by side"
   },
   {
    "t": "table",
    "head": [
     "Factor",
     "In-house",
     "Agency"
    ],
    "rows": [
     [
      [
       {
        "b": "Cost you can see"
       }
      ],
      [
       "Low: licenses and time."
      ],
      [
       "A fixed fee in a published band."
      ]
     ],
     [
      [
       {
        "b": "Cost you cannot see"
       }
      ],
      [
       "Staff time, stress and risk of a bad show."
      ],
      [
       "Little, since the scope is agreed."
      ]
     ],
     [
      [
       {
        "b": "Experience under pressure"
       }
      ],
      [
       "Depends on the team."
      ],
      [
       "Practiced; live shows are a production team's daily work."
      ]
     ],
     [
      [
       {
        "b": "Control"
       }
      ],
      [
       "Complete."
      ],
      [
       "Shared; you approve the run of show."
      ]
     ],
     [
      [
       {
        "b": "Speed"
       }
      ],
      [
       "As fast as your team has time for."
      ],
      [
       "Faster to start if the scope is clear."
      ]
     ],
     [
      [
       {
        "b": "Fits"
       }
      ],
      [
       "Small, repeat sessions on a known tool."
      ],
      [
       "Large, public or high-stakes events."
      ]
     ]
    ]
   },
   {
    "t": "h2",
    "c": "A middle route"
   },
   {
    "t": "p",
    "c": [
     "You can split the work. Keep the content, the registration and the host in-house and bring in a producer and technical director for the live show and the rehearsals. That takes the main risk off your team."
    ]
   },
   {
    "t": "h2",
    "c": "Questions to settle before you decide"
   },
   {
    "t": "ol",
    "items": [
     [
      "If this goes wrong in front of the audience, who notices, and what does it cost us?"
     ],
     [
      "Do we have someone who has run this size of event, on this platform, recently?"
     ],
     [
      "Can the person running the technology be free of every other role on the day?"
     ],
     [
      "What is our plan, and our named person, if the platform fails?"
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "If you cannot answer the last two with a name, that is the gap to fill. See ",
     {
      "href": "/guides/event-production-cost",
      "text": "what we charge"
     },
     " to compare against the cost of doing it yourself."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Nonprofits can often run small events in-house and bring in help only for the annual gala or a large online campaign."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Associations usually need help for the annual meeting, where the agenda is long and members are many, and can run monthly webinars themselves."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate teams often have an internal AV team for the room and need help for the remote audience."
    ]
   }
  ],
  "related": [
   "event-production-cost",
   "what-is-virtual-event-production",
   "webinar-production"
  ]
 },
 {
  "slug": "webinar-production",
  "title": "What is webinar production, and what does it cost?",
  "description": "What webinar production includes, how a produced webinar differs from running one yourself, and our published webinar band of $2,500 to $7,500.",
  "h1": "What is webinar production, and what does it cost?",
  "blurb": "What a produced webinar includes, when you need one and where it sits in our price band.",
  "answer": [
   "Webinar production means a producer and a technical director run the session while your speakers and host focus on the content. A moderated webinar from us sits in the $2,500 to $7,500 band, depending on speaker count and rehearsal."
  ],
  "facts": [
   [
    "Price",
    "$2,500 to $7,500 for a moderated webinar (directional, not a quote)."
   ],
   [
    "Timeline",
    "Setup and rehearsal go faster if the platform is already chosen."
   ],
   [
    "Staffing",
    "A host, a producer and a chat watcher; a technical director when there is video or more than a few speakers."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What a produced webinar includes"
   },
   {
    "t": "ul",
    "items": [
     [
      "Platform setup, registration and reminder flow."
     ],
     [
      "A short run of show with timings and who speaks when."
     ],
     [
      "A rehearsal with each speaker, including their slides and any video."
     ],
     [
      "A crew on the day: someone running the clock, someone watching audio and video, someone in the chat."
     ],
     [
      "A recording and a clean handoff afterward."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Self-run or produced"
   },
   {
    "t": "table",
    "head": [
     "Situation",
     "Run it yourself",
     "Bring in production"
    ],
    "rows": [
     [
      [
       {
        "b": "Internal training"
       }
      ],
      [
       "Fine for a single presenter on a familiar tool."
      ],
      [
       "If the audience is large or the content is sensitive."
      ]
     ],
     [
      [
       {
        "b": "Member or customer webinar"
       }
      ],
      [
       "Only if the speakers have used the platform."
      ],
      [
       "When the audience will notice a stumble."
      ]
     ],
     [
      [
       {
        "b": "Panel or multiple speakers"
       }
      ],
      [
       "Rarely, since handoffs are where it breaks."
      ],
      [
       "Usually yes."
      ]
     ],
     [
      [
       {
        "b": "Sponsored or paid session"
       }
      ],
      [
       "Not recommended."
      ],
      [
       "Yes. The sponsor will judge the show."
      ]
     ]
    ]
   },
   {
    "t": "h2",
    "c": "What moves the price inside the band"
   },
   {
    "t": "p",
    "c": [
     "Speaker count and rehearsal depth are two of the main drivers. A single presenter with one rehearsal sits toward the bottom. A panel of five, each rehearsed on the platform, with a live Q&A, sits toward the top. A series of sessions reduces setup per session. An in-room audience, parallel sessions or a backup stream pushes the job into the ",
     {
      "href": "/guides/event-production-cost",
      "text": "upper band"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "The day itself"
   },
   {
    "t": "p",
    "c": [
     "Speakers join a private backstage space before the start. The producer checks audio and video one last time, and the host does a quick walk through the opening. Questions are collected by the chat watcher and passed to the host in batches so that the host never reads from a chaotic feed."
    ]
   },
   {
    "t": "h2",
    "c": "After the webinar"
   },
   {
    "t": "p",
    "c": [
     "The recording is delivered for you to edit or post. Questions you could not get to are exported so you can answer them by email, which is often more valuable to attendees than the session itself."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "A nonprofit webinar often has a staff member as host and a board member as speaker. Rehearse the host on the platform so the show feels like theirs."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "An association webinar is usually education with continuing-credit expectations. Settle how attendance is recorded before you pick the platform."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate webinars often run on the company's own license. Tell us which one, since we plan the rehearsal around its settings and restrictions."
    ]
   }
  ],
  "related": [
   "event-production-cost",
   "how-to-host-a-virtual-event",
   "what-is-virtual-event-production"
  ]
 },
 {
  "slug": "hybrid-event-production",
  "title": "What does hybrid event production involve?",
  "description": "Hybrid event production explained: the crew, the added work and the cost drivers when an event runs in a room and online at the same time.",
  "h1": "What does hybrid event production involve?",
  "blurb": "The crew, the gear and the added work when an event is in a room and online at once.",
  "answer": [
   "Hybrid event production runs two audiences at once, the people in the room and the people online, and keeps them connected. It costs more than a virtual event because it adds a venue, more crew and a second set of things that can fail."
  ],
  "facts": [
   [
    "Price",
    "Hybrid events start at the top band: $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Plan from eight weeks out; venue access and site visits drive the schedule."
   ],
   [
    "Staffing",
    "The virtual crew, plus a technical lead in the venue and a person who owns the remote audience."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What is different from a virtual event"
   },
   {
    "t": "p",
    "c": [
     "A virtual event lives in one place, the platform. A hybrid event also lives in a venue, with its own audio, lighting, cameras and internet. The production job is to make both feel like one event: the room should not feel like a studio audience, and the remote viewers should not feel they are watching someone else's party."
    ]
   },
   {
    "t": "h2",
    "c": "The extra work, in order"
   },
   {
    "t": "ol",
    "items": [
     [
      {
       "b": "Venue walkthrough."
      },
      " Camera positions, audio sources, power and, above all, the internet connection, which should be tested rather than assumed."
     ],
     [
      {
       "b": "A run of show with two columns."
      },
      " What the room sees and hears, and what the remote audience sees and hears, minute by minute."
     ],
     [
      {
       "b": "Crew assigned by area."
      },
      " A technical lead in the venue, a technical director on the stream, a host, and someone who owns remote questions."
     ],
     [
      {
       "b": "Rehearsal in the room."
      },
      " Every cross-over moment is run at least once."
     ],
     [
      {
       "b": "Backup."
      },
      " A second internet path and a named person who makes the call to switch."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "What moves the price"
   },
   {
    "t": "p",
    "c": [
     "The same six drivers as any production apply: speaker count, rehearsal depth, single event or series, backup, in-room audience and concurrent tracks. Hybrid adds weight to two of them. The in-room audience is now a given, and the backup plan has to cover the venue network too. Our published range for this kind of event is the upper band, $10,000 to $50,000 and up, and the detail is in the ",
     {
      "href": "/guides/event-production-cost",
      "text": "cost guide"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "Where to spend and where to save"
   },
   {
    "t": "p",
    "c": [
     "Spend on rehearsal and on audio, in that order. Remote viewers forgive an average picture and do not forgive bad sound. Save on visual extras such as animated transitions and elaborate sets, which the room may admire and the remote audience barely sees."
    ]
   },
   {
    "t": "h2",
    "c": "What the venue must give you"
   },
   {
    "t": "ul",
    "items": [
     [
      "A wired internet connection you do not share with the audience."
     ],
     [
      "A clean audio feed from the room sound system."
     ],
     [
      "Access the day before to set up and test."
     ],
     [
      "A power plan and a place for the crew that is not in the sight line."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "A hybrid gala or program event has emotional moments you cannot repeat. Plan for those first and add remote viewers around them."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "An annual meeting has elections, motions and votes. Settle how remote members vote and are counted before anything else is planned."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "A company all-hands or product launch has a stage and a camera crew anyway. The extra work is giving remote viewers their own host and their own questions."
    ]
   }
  ],
  "related": [
   "hybrid-event-platforms",
   "event-production-cost",
   "virtual-event-rehearsal-and-backup"
  ]
 },
 {
  "slug": "virtual-summit-production",
  "title": "How do I produce a virtual summit or annual meeting?",
  "description": "How to produce a virtual summit or annual meeting: parallel tracks, member voting, staffing and where the work lands in our $10,000 to $50,000 and up band.",
  "h1": "How do I produce a virtual summit or annual meeting?",
  "blurb": "How multi-track summits and annual meetings are staffed, scheduled and priced.",
  "answer": [
   "A virtual summit is several events run at once, so every parallel track is its own production and all of them need a shared schedule. An association annual meeting adds voting and member records on top, and that is why these events sit in our upper band."
  ],
  "facts": [
   [
    "Price",
    "$10,000 to $50,000 and up for summits and annual meetings (directional, not a quote)."
   ],
   [
    "Timeline",
    "Start at twelve weeks if you have more than two tracks; start the voting and credit plan first."
   ],
   [
    "Staffing",
    "A floor producer over the whole event, and producers, technical directors, hosts and Q&A moderators for the rooms."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "What makes a summit different"
   },
   {
    "t": "p",
    "c": [
     "A webinar has one stage. A summit has several, running in parallel, with attendees moving between them. That brings four new problems: moving people between rooms without getting lost, keeping all tracks to time, supporting speakers who are in different places, and keeping one set of records for the whole event."
    ]
   },
   {
    "t": "h2",
    "c": "The staffing model"
   },
   {
    "t": "table",
    "head": [
     "Role",
     "What they do"
    ],
    "rows": [
     [
      [
       {
        "b": "Floor producer"
       }
      ],
      [
       "Holds the master schedule and decides when a track holds or moves on."
      ]
     ],
     [
      [
       {
        "b": "Track producer"
       }
      ],
      [
       "Runs the run of show for that room."
      ]
     ],
     [
      [
       {
        "b": "Technical director"
       }
      ],
      [
       "Switches the stream and watches audio and video."
      ]
     ],
     [
      [
       {
        "b": "Host"
       }
      ],
      [
       "Introduces speakers and manages the audience."
      ]
     ],
     [
      [
       {
        "b": "Q&A moderator"
       }
      ],
      [
       "Sorts and passes questions."
      ]
     ],
     [
      [
       {
        "b": "Support desk"
       }
      ],
      [
       "Helps attendees who cannot get in."
      ]
     ]
    ]
   },
   {
    "t": "h2",
    "c": "The association annual meeting"
   },
   {
    "t": "p",
    "c": [
     "Associations bring tasks that other events do not have: a member vote or election, a quorum, a record of who attended for credit, and a legal requirement to run it by the bylaws. Settle those first. The platform and the production plan follow from them, and not the other way round."
    ]
   },
   {
    "t": "h2",
    "c": "Scheduling parallel tracks"
   },
   {
    "t": "ul",
    "items": [
     [
      "Put the sessions people must see in different time slots from each other."
     ],
     [
      "Leave a gap between slots for people to move and for a track that runs over."
     ],
     [
      "Give each track its own rehearsal, and one rehearsal of the full schedule."
     ],
     [
      "Decide in advance which tracks are recorded and which are live only."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Where the money goes"
   },
   {
    "t": "p",
    "c": [
     "Crew per track is the largest line, followed by rehearsal time. Our published range for a summit or annual meeting is $10,000 to $50,000 and up; see the ",
     {
      "href": "/guides/event-production-cost",
      "text": "cost guide"
     },
     " for what moves a job within it."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "A nonprofit summit is often a fundraising or advocacy day. Keep the number of tracks small and the program tight so each room feels full."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "An association annual meeting has votes, motions and credit. This is the case this page is written for."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "A corporate summit usually has executives in several places and a strong need for a consistent look across tracks."
    ]
   }
  ],
  "related": [
   "hybrid-event-production",
   "virtual-event-management",
   "virtual-event-rehearsal-and-backup"
  ]
 },
 {
  "slug": "run-of-show",
  "title": "What is an event run of show, and how do I write one?",
  "description": "What a run of show is, what goes in one, an illustrative example and a free downloadable template with no form.",
  "h1": "What is an event run of show, and how do I write one?",
  "blurb": "How to write a run of show, with a downloadable template and no sign-up.",
  "answer": [
   "A run of show is the minute-by-minute plan every person on the event works from: what happens, who does it, what is on screen and who cues the next thing. Write it before the first rehearsal, and update it after each one."
  ],
  "facts": [
   [
    "Price",
    "Moderated webinars $2,500 to $7,500; summits, conferences and hybrid events $10,000 to $50,000 and up (directional, not a quote)."
   ],
   [
    "Timeline",
    "Write the first draft at four weeks out and freeze it a day before the show."
   ],
   [
    "Staffing",
    "The producer owns it; the host, technical director and every speaker see the same version."
   ]
  ],
  "body": [
   {
    "t": "p",
    "c": [
     {
      "href": "/guides/downloads/run-of-show-template.csv",
      "text": "Download the run of show template (CSV, opens in any spreadsheet, no sign-up)"
     }
    ]
   },
   {
    "t": "h2",
    "c": "What goes in it"
   },
   {
    "t": "p",
    "c": [
     "Each line is one moment. For every moment, write the clock time, how long it lasts, what the audience sees and hears, who is speaking, who is on the crew cue for it, and what happens if it goes wrong. The last column is the one most templates leave out, and the one you will use most on the day."
    ]
   },
   {
    "t": "h2",
    "c": "An illustrative example"
   },
   {
    "t": "p",
    "c": [
     "This is a made-up sixty-minute webinar, shown to explain the layout. It is not a client show."
    ]
   },
   {
    "t": "table",
    "head": [
     "Time",
     "Length",
     "On screen",
     "Who",
     "Cue / fallback"
    ],
    "rows": [
     [
      [
       {
        "b": "0:00"
       }
      ],
      [
       "5 min"
      ],
      [
       "Holding slide, music"
      ],
      [
       "Producer"
      ],
      [
       "Open the room; start the recording."
      ]
     ],
     [
      [
       {
        "b": "0:05"
       }
      ],
      [
       "3 min"
      ],
      [
       "Host on camera"
      ],
      [
       "Host"
      ],
      [
       "Welcome and housekeeping. If host is late: producer reads the welcome slide."
      ]
     ],
     [
      [
       {
        "b": "0:08"
       }
      ],
      [
       "20 min"
      ],
      [
       "Presenter slides"
      ],
      [
       "Speaker 1"
      ],
      [
       "Producer cues slides. If sharing fails: presenter sends slides to producer to share."
      ]
     ],
     [
      [
       {
        "b": "0:28"
       }
      ],
      [
       "20 min"
      ],
      [
       "Panel, three cameras"
      ],
      [
       "Speakers 2 to 4"
      ],
      [
       "Chat watcher passes questions in batches."
      ]
     ],
     [
      [
       {
        "b": "0:48"
       }
      ],
      [
       "10 min"
      ],
      [
       "Host on camera"
      ],
      [
       "Host"
      ],
      [
       "Questions; read aloud before answering."
      ]
     ],
     [
      [
       {
        "b": "0:58"
       }
      ],
      [
       "2 min"
      ],
      [
       "Closing slide"
      ],
      [
       "Host"
      ],
      [
       "Say what happens next. Stop recording after the slide."
      ]
     ]
    ]
   },
   {
    "t": "h2",
    "c": "How to write one"
   },
   {
    "t": "ol",
    "items": [
     [
      "List the moments the audience came for. Put those on the clock first."
     ],
     [
      "Add everything around them: the opening, transitions, the close."
     ],
     [
      "Add time between moments. A speaker switch is never instant online."
     ],
     [
      "For each line, name one person who cues it and one fallback."
     ],
     [
      "Share it with everybody who has a role, and put a version number on it."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "Changing it in rehearsal"
   },
   {
    "t": "p",
    "c": [
     "The first draft is wrong in small ways. A speaker needs two more minutes, a video needs a cue, a handoff is awkward. Update the document after every rehearsal and tell people what changed, instead of relying on memory."
    ]
   },
   {
    "t": "h2",
    "c": "Mistakes to avoid"
   },
   {
    "t": "ul",
    "items": [
     [
      "Planning every minute to the second and leaving no room for a late start."
     ],
     [
      "Writing the fallback in your head only."
     ],
     [
      "Letting two versions circulate."
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "For the full set of weeks before the show, use the ",
     {
      "href": "/guides/virtual-event-planning-checklist",
      "text": "planning checklist"
     },
     "."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "For a nonprofit program, add the moments that matter to donors, such as a story or an ask, and place them where attention is highest."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "For an association, add a line for any vote, motion or announcement that needs to be recorded."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "For a corporate event, add a line for legal or compliance statements that must be read aloud."
    ]
   }
  ],
  "related": [
   "virtual-event-rehearsal-and-backup",
   "virtual-event-planning-checklist",
   "how-to-host-a-virtual-event"
  ]
 },
 {
  "slug": "virtual-event-rehearsal-and-backup",
  "title": "How do I rehearse a virtual event and plan for failure?",
  "description": "How to rehearse a virtual event and plan for failure: rehearsing each speaker on the platform, staffing the crew and writing a backup plan with named owners.",
  "h1": "How do I rehearse a virtual event and plan for failure?",
  "blurb": "How to rehearse each speaker, how many people you need and what a backup plan names.",
  "answer": [
   "Rehearse every speaker individually on the real platform, and write a backup plan that names the failure, the answer and the person who calls it. Those two habits prevent most of the failures an audience remembers."
  ],
  "facts": [
   [
    "Price",
    "Rehearsal and backup are the first things to protect in any budget, in either band: $2,500 to $7,500 for webinars, $10,000 to $50,000 and up for summits (directional, not a quote)."
   ],
   [
    "Timeline",
    "Rehearse in the last two weeks, and write the backup plan at four."
   ],
   [
    "Staffing",
    "A producer, a technical director and a standby person who can take over any single role."
   ]
  ],
  "body": [
   {
    "t": "h2",
    "c": "Rehearse each speaker, not just the group"
   },
   {
    "t": "p",
    "c": [
     "A group run-through checks the flow. It does not check whether this speaker's microphone is selected, whether their slides share, or whether their company laptop blocks the camera. Book fifteen to twenty minutes with each person, on the same platform and link, from the device and room they will use on the day."
    ]
   },
   {
    "t": "h2",
    "c": "What to check in each rehearsal"
   },
   {
    "t": "ul",
    "items": [
     [
      "Audio level and background noise."
     ],
     [
      "Camera framing, lighting and what is visible behind them."
     ],
     [
      "Sharing slides and playing any video with sound."
     ],
     [
      "Joining from the backstage link, and what to do if they are dropped."
     ],
     [
      "The two or three moments where they hand off to someone else."
     ]
    ]
   },
   {
    "t": "h2",
    "c": "How do StreamYard and LiveKit fit a backup plan?"
   },
   {
    "t": "p",
    "c": [
     {
      "href": "https://streamyard.com/",
      "text": "StreamYard"
     },
     " offers a browser-based studio for producing, broadcasting and recording video. ",
     {
      "href": "https://docs.livekit.io/intro/basics/",
      "text": "LiveKit"
     },
     " provides real-time media and data infrastructure that developers integrate into applications. They serve different roles, so comparing the two names alone is not an event plan. Decide who runs the studio, who owns the attendee room, and what the crew switches to if either fails. Rehearse that transition on the actual system."
    ]
   },
   {
    "t": "h2",
    "c": "A backup plan names three things"
   },
   {
    "t": "table",
    "head": [
     "Failure",
     "The answer",
     "Who calls it"
    ],
    "rows": [
     [
      [
       {
        "b": "A speaker drops out"
       }
      ],
      [
       "Host bridges; producer calls the speaker; standby takes over if needed."
      ],
      [
       "Producer"
      ]
     ],
     [
      [
       {
        "b": "The presenter cannot share slides"
       }
      ],
      [
       "Producer shares them from a copy sent in advance."
      ],
      [
       "Technical director"
      ]
     ],
     [
      [
       {
        "b": "The platform stalls for everyone"
       }
      ],
      [
       "Switch to the second stream and email the join link."
      ],
      [
       "Producer, with the client lead"
      ]
     ],
     [
      [
       {
        "b": "Audio fails"
       }
      ],
      [
       "Swap to a phone dial-in or a backup microphone."
      ],
      [
       "Technical director"
      ]
     ]
    ]
   },
   {
    "t": "p",
    "c": [
     "The table is a pattern, not a template. What matters is that each row has a person's name next to it before the day."
    ]
   },
   {
    "t": "h2",
    "c": "How many people do you need on the crew"
   },
   {
    "t": "p",
    "c": [
     "Enough that no one person is the only answer for two things at once. A host who is also fixing audio is a single point of failure. For a small webinar that means a host and a producer. For anything with live video or more than a few speakers, add a technical director and a person who watches the chat."
    ]
   },
   {
    "t": "h2",
    "c": "The order to spend in"
   },
   {
    "t": "p",
    "c": [
     "Rehearsal first, then audio, then backup, then visual polish. A clean show with plain slides beats a polished show that stalls."
    ]
   },
   {
    "t": "h2",
    "c": "Who is asking, and what changes for them"
   },
   {
    "t": "h3",
    "c": "Nonprofits and education"
   },
   {
    "t": "p",
    "c": [
     "Nonprofit speakers are often volunteers who have not presented online. Offer a short practice session, and a phone number to reach a person."
    ]
   },
   {
    "t": "h3",
    "c": "Associations"
   },
   {
    "t": "p",
    "c": [
     "Association speakers may be on varied devices and networks. Collect slides ahead of time as a backup."
    ]
   },
   {
    "t": "h3",
    "c": "Corporate teams"
   },
   {
    "t": "p",
    "c": [
     "Corporate speakers are often on managed laptops with locked settings. Test sharing and camera permissions on the machine they will use."
    ]
   }
  ],
  "related": [
   "run-of-show",
   "hybrid-event-production",
   "how-to-host-a-virtual-event"
  ]
 }
];
