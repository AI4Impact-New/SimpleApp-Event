import type { FooterColumn } from "@/components/navigation/Footer";
import type { NavLink } from "@/components/navigation/NavBar";
import { COMPANY_NAME, POLICY_LINKS } from "@/content/legal";

export type Track = {
  id: string;
  number: string;
  family: "Build" | "Data" | "Product";
  title: string;
  badge?: string;
  description: string;
  level: string;
  duration: string;
  weekly: string;
  projects: string;
  projectCount: number;
  fee: string;
  /** False until this track is published in the backend billing catalog. */
  demoCheckoutEnabled?: boolean;
  /** Finder card only; falls back to `level` when absent. */
  need?: string;
  roles?: string;
  /** Course detail page; tracks without one link to the listing. */
  href?: string;
};

export const TRACKS: Track[] = [
  {
    id: "az",
    demoCheckoutEnabled: false,
    number: "01",
    family: "Data",
    title: "Azure/Fabric Data Engineering",
    description: "Build Azure and Microsoft Fabric pipelines, from ADF ingestion and Databricks lakehouses to Power BI reports.",
    level: "Beginner–Advanced",
    duration: "8 weeks",
    weekly: "10–15 hrs",
    projects: "1 mini + 1 end-to-end",
    projectCount: 2,
    fee: "₹25,000",
    need: "SQL and Python basics — both covered in the training",
    roles: "Azure Data Engineer · Data Engineer · Fabric Data Engineer · Data Analyst",
    href: "/courses/azure-fabric-data-engineering",
  },
  {
    id: "fde",
    number: "02",
    family: "Build",
    title: "Forward Deployed AI Engineer",
    badge: "Flagship",
    description: "Own an AI solution end to end — from client discovery to a deployed, monitored system.",
    level: "Advanced",
    duration: "12–24 weeks",
    weekly: "8–10 hrs",
    projects: "4 incl. capstone",
    projectCount: 4,
    fee: "₹69,999",
    need: "Programming fundamentals in any language",
    roles: "Forward Deployed Engineer · Applied AI Engineer · AI Solutions Engineer",
    href: "/courses/forward-deployed-ai-engineer",
  },
  {
    id: "gen",
    number: "03",
    family: "Build",
    title: "Generative AI & Agentic Systems Engineer",
    description: "Build retrieval, tool-using agents and evaluation pipelines that hold up in production.",
    level: "Intermediate–Advanced",
    duration: "10–12 weeks",
    weekly: "8–10 hrs",
    projects: "4 incl. capstone",
    projectCount: 4,
    fee: "₹44,999",
    need: "Python and working with REST APIs",
    roles: "GenAI Engineer · AI Agent Engineer · LLMOps Engineer",
    href: "/courses/generative-ai-agentic-systems-engineer",
  },
  {
    id: "dp",
    number: "04",
    family: "Data",
    title: "Data & AI Platform Engineer",
    description: "Build reliable batch and streaming platforms that feed analytics and AI workloads.",
    level: "Intermediate",
    duration: "12–16 weeks",
    weekly: "8–10 hrs",
    projects: "4 incl. capstone",
    projectCount: 4,
    fee: "₹49,999",
    need: "SQL and basic programming in any language",
    roles: "Data Engineer · Analytics Engineer · Data Platform Engineer",
    href: "/courses/data-ai-platform-engineer",
  },
  {
    id: "ds",
    number: "05",
    family: "Data",
    title: "Data Science, Analytics & Decision Intelligence",
    description: "Turn messy business data into analysis, models and recommendations leaders act on.",
    level: "Beginner–Intermediate",
    duration: "10–12 weeks",
    weekly: "8–10 hrs",
    projects: "5 incl. capstone",
    projectCount: 5,
    fee: "₹39,999",
    need: "Basic mathematics and spreadsheet familiarity",
    roles: "Data Analyst · Business / Product Analyst · Junior Data Scientist",
    href: "/courses/data-science-analytics-decision-intelligence",
  },
  {
    id: "ml",
    number: "06",
    family: "Build",
    title: "Applied AI & Machine Learning Engineer",
    description: "Train, deploy and monitor ML models as reliable services, not notebook experiments.",
    level: "Intermediate",
    duration: "12–16 weeks",
    weekly: "8–10 hrs",
    projects: "4 incl. capstone",
    projectCount: 4,
    fee: "₹49,999",
    need: "Python, SQL basics and statistics fundamentals",
    roles: "Machine Learning Engineer · Applied Scientist · MLOps Engineer",
    href: "/courses/applied-ai-machine-learning-engineer",
  },
  {
    id: "prod",
    number: "07",
    family: "Product",
    title: "AI Product & Automation Builder",
    description: "Find AI opportunities, write the PRD, prototype and launch workflows people adopt.",
    level: "All Levels",
    duration: "8–10 weeks",
    weekly: "8–10 hrs",
    projects: "4 incl. capstone",
    projectCount: 4,
    fee: "₹34,999",
    need: "Basic digital fluency — no coding required",
    roles: "AI Product Manager · Automation Specialist · AI Business Analyst",
    href: "/courses/ai-product-automation-builder",
  },
  {
    id: "abt",
    /** Fee and cohort dates are not announced yet; send enquiries to guidance. */
    demoCheckoutEnabled: false,
    number: "08",
    family: "Product",
    title: "AI-Driven Business Transformation",
    description: "Connect strategy, P&L, business intelligence and AI, and turn them into measurable business outcomes.",
    level: "Professional · Executive",
    duration: "8 weeks",
    weekly: "10–15 hrs",
    projects: "1 applied exercise + capstone",
    projectCount: 2,
    fee: "Fee on request",
    need: "8+ years of professional experience — no coding required",
    roles: "Functional Head · Business Unit Leader · General Manager · Transformation Consultant",
    href: "/courses/ai-driven-business-transformation",
  },
];

export const FINDER_OPTIONS: { label: string; trackId: Track["id"] }[] = [
  { label: "Engineer data on Azure and Fabric", trackId: "az" },
  { label: "Ship AI into real businesses", trackId: "fde" },
  { label: "Build data platforms and pipelines", trackId: "dp" },
  { label: "Turn data into decisions", trackId: "ds" },
  { label: "Train and deploy ML models", trackId: "ml" },
  { label: "Build LLM apps and agents", trackId: "gen" },
  { label: "Lead AI products and automation", trackId: "prod" },
];

export const ANNOUNCEMENTS = [
  "Explore eight career tracks in AI, data and product",
  "Structured learning and real-world projects",
  "Book free career guidance",
];

export const NAV_LINKS: NavLink[] = [
  { label: "Career tracks", href: "/courses" },
  { label: "Programme+", href: "/programme-plus" },
  { label: "Certification", href: "/certification" },
  { label: "Trainers", href: "/trainers" },
  { label: "Hire from us", href: "/hire-from-us" },
];

export type Trainer = {
  /** Profile route: /trainers/[slug]. */
  slug: string;
  name: string;
  initials: string;
  /** Specialism line, shown on the home row and the trainer card. */
  subtitle: string;
  /** Optional job title under the name on the trainers page. */
  role?: string;
  /** e.g. "Lead trainer · DAPE"; codes are the short track names used in timetables. */
  assignments: string[];
  /** Weekly clarification topics on the profile page. */
  topics: string[];
  /** Optional long-form profile; the profile page falls back to `subtitle` when absent. */
  photo?: { src: string; alt: string };
  company?: string;
  intro?: string;
  bio?: { title: string; paragraphs: string[] };
  expertise?: { title: string; body: string }[];
  credentials?: string[];
  approach?: string;
  /** Heading for the approach callout; defaults to "<first name>'s approach to learning". */
  approachTitle?: string;
  /** Headline numbers in the profile hero, e.g. { value: "15+", label: "years in IT" }. */
  stats?: { value: string; label: string }[];
  /** Short lead paragraph shown above the bio paragraphs. */
  lead?: string;
  /** Focus areas shown under the bio. */
  focus?: { title: string; body: string }[];
  /** Training programmes, each with the tools it covers. */
  programmes?: { title: string; tools: string[] }[];
  modules?: string[];
  /** Public links (LinkedIn, YouTube…). */
  links?: { label: string; href: string; display: string }[];
};

export const TRAINERS: Trainer[] = [
  {
    slug: "bhaskar-m",
    name: "Bhaskar GM",
    initials: "BG",
    role: "Azure Data Engineering Architect · Microsoft Fabric Specialist · Databricks Engineer · Power BI & Analytics Leader",
    subtitle: "15+ years in IT and 7+ in data engineering; designs Lakehouse platforms on Azure and Microsoft Fabric",
    assignments: ["Lead trainer · AFDE", "Lead trainer · DAPE"],
    topics: ["Azure Data Factory", "Databricks", "Delta Lake", "Microsoft Fabric", "Power BI"],
    photo: { src: "/trainers/bhaskar-gm.jpg", alt: "Portrait of Bhaskar GM" },
    company: "Tungsten Automation · Trainer, Azure Data Engineering & Microsoft Fabric Data Engineering",
    intro: "Designs modern data platforms on Azure and Microsoft Fabric, and trains the engineers who build them.",
    stats: [
      { value: "15+", label: "years in IT" },
      { value: "7+", label: "years in Data Engineering" },
      { value: "5+", label: "years in Power BI" },
    ],
    lead: "Bhaskar GM has spent more than 15 years in IT turning scattered enterprise data into platforms people trust. He designs Lakehouse architectures on Azure and Microsoft Fabric, writes the pipelines and Spark code that run them, and builds the Power BI models that leaders use to make decisions.",
    bio: {
      title: "An architect who builds, and a trainer who has done the work.",
      paragraphs: [
        "His work covers the full journey of data. It starts at the source, in SQL Server, Oracle, SAP, NetSuite, Salesforce, SFTP folders and REST APIs, and ends in governed, analytics-ready datasets and executive dashboards. Before joining Tungsten Automation, he led delivery as a Technical Manager at Launch IT Consulting.",
        "Bhaskar brings the same projects into the classroom. His training in Azure Data Engineering, Microsoft Fabric, Databricks, PySpark, Delta Lake and Power BI follows the way real platforms are built. Learners leave able to design, build and explain a working pipeline of their own.",
      ],
    },
    focus: [
      { title: "Lakehouse platforms", body: "Medallion architecture with Bronze, Silver and Gold layers on Delta Lake. In Fabric he works across OneLake, Lakehouse, Warehouse, Dataflows Gen2, Notebooks and the SQL Analytics Endpoint." },
      { title: "Pipelines and ingestion", body: "Metadata-driven Azure Data Factory and Fabric pipelines that load many tables from one reusable design, with watermark-based incremental loads, SCD Type 1 and Type 2, and audit logging built in." },
      { title: "REST API sources", body: "Pipelines that pull data from REST APIs with OAuth, API key or managed identity authentication, handle pagination and retries, and land JSON in the lake before flattening it into Delta tables." },
      { title: "Spark at scale", body: "PySpark and Spark SQL transformations on Databricks, with partitioning, deduplication, MERGE and upsert patterns, and performance tuning for large data volumes." },
      { title: "Analytics that hold up", body: "Power BI semantic models, dimensional design, Power Query, DAX and KPI dashboards, built on top of clean, governed data so reports stay consistent across teams." },
      { title: "Architecture and leadership", body: "HLD and LLD documents, source-to-target mappings, enterprise data models, technical standards and deployment strategies, plus mentoring and code and architecture reviews for engineering teams." },
    ],
    expertise: [
      { title: "Microsoft Azure", body: "Azure Data Factory, Azure Databricks, ADLS Gen2, Azure Synapse, Azure Key Vault, Azure Functions, Logic Apps" },
      { title: "Microsoft Fabric", body: "OneLake, Lakehouse, Dataflows Gen2, Fabric Notebooks, Fabric Warehouse, SQL Analytics Endpoint, Power BI" },
      { title: "Data Engineering", body: "Apache Spark, PySpark, Spark SQL, Delta Lake, ETL/ELT, Medallion Architecture, incremental loading, metadata-driven frameworks, REST API ingestion" },
      { title: "Databases & Sources", body: "SQL Server, Azure SQL, Oracle, SAP, NetSuite, Salesforce, REST APIs (authentication, pagination), SFTP and files" },
      { title: "Analytics", body: "Power BI, Power Query, DAX, semantic models, star schema, snowflake schema" },
      { title: "Architecture & Governance", body: "Data architecture, SCD Type 1 & 2, data quality, RBAC, managed identity, auditing, monitoring, enterprise data governance" },
    ],
    programmes: [
      {
        title: "Azure Data Engineering",
        tools: ["Azure Data Lake Storage Gen2", "Azure SQL Database", "Azure Data Factory", "Azure Databricks", "Azure Key Vault"],
      },
      {
        title: "Microsoft Fabric Data Engineering",
        tools: ["Lakehouse", "Data Pipelines", "Notebooks", "Azure Key Vault"],
      },
    ],
    modules: [
      "SQL for Data Engineers",
      "Python Basics",
      "Apache Spark & PySpark",
      "Spark Internals & Performance Tuning",
      "Delta Lake",
      "Unity Catalog",
      "ADF Activities & Mini Projects",
      "REST API Ingestion",
      "OLTP, OLAP, ETL & ELT",
      "Data Modeling",
      "Power BI",
      "Interview Preparation",
    ],
    approachTitle: "Professional focus",
    approach:
      "Designing modern data platforms that connect enterprise data to business value, from ingestion and engineering to analytics and decision-making. In the classroom that means learning each concept, then building it: working code, diagrams, hands-on labs, mini projects and interview questions drawn from real data engineering work.",
    links: [
      { label: "LinkedIn", href: "https://www.linkedin.com/in/bhaskar-marsikam", display: "linkedin.com/in/bhaskar-marsikam" },
      { label: "YouTube", href: "https://www.youtube.com/@bhaskargonegandla?sub_confirmation=1", display: "youtube.com/@bhaskargonegandla" },
    ],
  },
  {
    slug: "kamal-k-naidu",
    name: "Kamal Kishore Naidu",
    initials: "KN",
    role: "Business Strategy & Transformation Leader · AI & Data Intelligence Practitioner · Executive Mentor",
    subtitle: "Founder & CEO of PayIntelli; 25+ years leading strategy, data intelligence and AI-led transformation",
    assignments: ["Lead trainer · ABT", "Lead trainer · DSDI"],
    topics: ["SQL for analysis", "KPI design", "Funnels and cohorts", "Power BI"],
    photo: { src: "/trainers/kamal-k-naidu.png", alt: "Portrait of Kamal Kishore Naidu" },
    company: "Founder & CEO, PayIntelli · AI4Impact Trainer",
    intro:
      "Brings more than 25 years of leadership experience to the intersection of business strategy, digital transformation, data intelligence and AI-led business performance.",
    stats: [
      { value: "25+", label: "years of experience" },
      { value: "5", label: "countries in global leadership" },
      { value: "$350M+", label: "additional client revenue through optimisation" },
    ],
    lead: "Kamal Kishore Naidu is a business and technology leader with over 25 years of experience spanning hospitality, iGaming, fintech and global financial services. His career has focused on helping organisations translate strategy into execution — improving commercial performance, strengthening operations, using data to make better decisions and preparing businesses for technology-led change.",
    bio: {
      title: "Turning business strategy into measurable transformation.",
      paragraphs: [
        "He is currently the Founder & CEO of PayIntelli, where he is building an AI-native business intelligence and payments technology platform. Previously, he held senior international leadership roles, including Managing Director of a UK-headquartered acquiring bank with operations across five countries and global annual processing volumes of approximately US$30 billion. He has led teams across Europe, the US and Asia, working at the intersection of corporate strategy, analytics, operations, risk and commercial growth.",
        "Kamal is recognised for connecting the boardroom view with operational reality: clarifying strategic priorities, understanding the economics of a business, identifying performance gaps and using data and technology to improve outcomes. His work has included initiatives associated with a 2.7% improvement in merchant conversion and more than US$350 million in additional revenue for clients through optimisation initiatives.",
        "A lifelong practitioner and builder, Kamal is now applying AI and agentic systems to real business workflows — from onboarding and risk monitoring to reporting, reconciliation and decision support. He brings these practical lessons into the classroom, helping participants understand not just what AI can do, but where it creates business value, how to evaluate it and how to lead adoption responsibly.",
      ],
    },
    credentials: [
      "Digital Business Leadership Programme · Cornell University",
      "AI & Machine Learning · Great Lakes / IIT Chicago",
      "Applied Finance · IIM Calcutta",
      "Six Sigma Master Black Belt",
      "Lean Practitioner",
      "ITIL Foundation",
      "Top 10 CSOs in India · 2023",
    ],
    focus: [
      { title: "Business strategy & execution", body: "Strategic planning, business model thinking, market positioning, operating priorities, execution roadmaps and performance measurement." },
      { title: "Digital & AI transformation", body: "Identifying high-value AI use cases, assessing organisational readiness, redesigning workflows and moving from experimentation to adoption." },
      { title: "Data & business intelligence", body: "Using analytics, KPIs and management information to understand performance, identify trends, improve visibility and support better decisions." },
      { title: "Commercial & P&L leadership", body: "Revenue growth, unit economics, cost optimisation, customer conversion, productivity and the commercial implications of strategic choices." },
      { title: "Organisational transformation", body: "Change leadership, process improvement, operating-model effectiveness, governance and aligning people, processes and technology." },
      { title: "Leadership in global markets", body: "Building and leading cross-functional teams, managing complexity across geographies and translating international experience into practical business insight." },
    ],
    programmes: [
      {
        title: "AI-Driven Business Transformation",
        tools: ["AI opportunity identification", "Business process redesign", "AI adoption strategy", "Agentic AI in the enterprise", "AI governance & risk"],
      },
      {
        title: "Business Strategy & Intelligence",
        tools: ["Strategic planning", "KPI frameworks", "Data-led decision-making", "Commercial performance", "Transformation roadmaps"],
      },
    ],
    modules: [
      "AI for Business Leaders",
      "Generative AI & Agentic AI",
      "AI Use-Case Prioritisation",
      "Digital Business Models",
      "Business Intelligence",
      "Data-Driven Leadership",
      "Strategy to Execution",
      "P&L and Unit Economics",
      "Operational Excellence",
      "Change Management",
      "AI Governance",
      "Executive Decision-Making",
    ],
    approachTitle: "Practical, executive-led learning",
    approach:
      "Kamal’s teaching connects frameworks with the realities of running a business. Participants work through business scenarios, practical examples and decision-making exercises to understand where transformation should begin, how to build a business case, how to measure outcomes and how to bring people along. The emphasis is on critical thinking and application — not technology for its own sake.",
    links: [
      { label: "LinkedIn", href: "https://www.linkedin.com/in/kamal-kishore-naidu-6999ab2b/", display: "linkedin.com/in/kamal-kishore-naidu-6999ab2b" },
    ],
  },
  {
    slug: "tarun-kesavan",
    name: "Tarun Kesavan Menon",
    initials: "TK",
    role: "Lead Trainer · Generative AI & Agentic Systems Engineer",
    subtitle: "Lead AI Engineer at PayIntelli, building LLM, RAG and multi-agent systems for fintech",
    assignments: ["Lead trainer · GENAI", "Lead trainer · FDE"],
    topics: ["RAG pipelines", "Prompt design", "Agent workflows", "LLM evaluation"],
    photo: {
      src: "/trainers/tarun-kesavan.jpg",
      alt: "Portrait of Tarun Kesavan Menon wearing a navy blue blazer",
    },
    company: "Lead AI Engineer, PayIntelli",
    intro:
      "Building intelligent systems for the real world, and helping the next generation of engineers learn how to do the same.",
    bio: {
      title: "From building AI products to building AI talent.",
      paragraphs: [
        "Tarun Kesavan Menon is the Lead AI Engineer at PayIntelli, an Intelligence Layer for Modern Commerce, where he works on advanced AI-driven products for the financial technology ecosystem. His work spans Generative AI, multi-agent systems, Large Language Models (LLMs), Retrieval-Augmented Generation (RAG) and cloud AI infrastructure.",
        "At PayIntelli, he has contributed to DeepSearch, a multi-agent conversational AI platform for B2B financial institutions, integrating Claude and multiple AI providers with intelligent fallback architecture.",
        "Previously, at Hexagon AB (R&D), Tarun helped build enterprise RAG solutions deployed across European offices, reducing documentation lookup time by 80%. He also worked on applied AI projects involving computer vision, geospatial data and video analytics.",
      ],
    },
    expertise: [
      { title: "Generative AI & LLMs", body: "LLM applications, prompt engineering and model integration" },
      { title: "Agentic AI", body: "Multi-agent architectures and intelligent workflows" },
      { title: "RAG & Conversational AI", body: "Production-grade retrieval and enterprise knowledge systems" },
      { title: "Cloud AI Engineering", body: "AWS Bedrock, Azure AI and scalable infrastructure" },
      { title: "Applied Machine Learning", body: "Deep learning, computer vision and model deployment" },
      { title: "AI Product Development", body: "Taking ideas from requirements to deployed applications" },
    ],
    credentials: [
      "AWS Certified Solutions Architect – Associate",
      "AWS Certified AI Practitioner",
      "AWS Certified Cloud Practitioner",
      "Azure AI Fundamentals",
      "Red Hat Certified Enterprise Developer",
    ],
    approach:
      "Move beyond AI theory. Understand the foundations, build working systems, connect the components and learn what it takes to deploy intelligent applications in real-world environments.",
  },
  {
    slug: "shuja-l-p",
    name: "Shuja L P",
    initials: "SL",
    subtitle: "Data visualisation, storytelling and web visuals",
    assignments: ["Co-trainer · DSDI"],
    topics: ["Chart selection", "Data storytelling", "Dashboard layout", "Web visuals"],
  },
  {
    slug: "naveen-g",
    name: "Naveen G",
    initials: "NG",
    subtitle: "Statistics, machine learning and explainable models",
    assignments: ["Lead trainer · AIML", "Lead trainer · DSDI"],
    topics: ["Statistics", "Model evaluation", "Feature engineering", "Explainability"],
  },
  {
    slug: "ritesh",
    name: "Ritesh Pandey",
    initials: "RP",
    role: "Product Leader · Agile Practitioner · AI Product & Automation Educator",
    subtitle: "About 14 years building B2B SaaS products across fintech and investment banking; leads AI product and automation training",
    assignments: ["Lead trainer · APAB"],
    topics: ["Product discovery", "Writing PRDs", "Product metrics", "AI automation"],
    photo: { src: "/trainers/ritesh-pandey.jpg", alt: "Portrait of Ritesh Pandey" },
    company: "Lead Trainer, AI Product & Automation Builder · AI4Impact",
    intro: "Helps professionals turn business problems into AI products people actually use, from discovery and PRDs to prototypes, working automation and launch.",
    stats: [
      { value: "14+", label: "years in product & technology" },
      { value: "5", label: "organisations across product, fintech & technology" },
      { value: "AI", label: "product thinking to working automation" },
    ],
    lead: "A product leader and Agile practitioner with approximately 14 years of experience building and scaling B2B SaaS products across fintech and investment banking, bringing together product strategy, technical architecture and practical AI-enabled product delivery.",
    bio: {
      title: "Bridging product strategy, engineering and real-world AI adoption.",
      paragraphs: [
        "Ritesh Pandey has driven scalable B2B SaaS solutions across fintech and investment banking ecosystems, including wealth management, compliance and trading systems. His work sits at the intersection of strategic product management and deep technical architecture: translating complex business needs into product vision, roadmaps, requirements and delivery plans. His experience includes next-generation systems, FIX-protocol-backed low-latency platforms, microservices and the redesign of business-critical product workflows.",
        "His professional journey includes product and business analysis roles with Orion, London Stock Exchange, Upstox, Eze Software and Genpact. In his current Product Manager role at Orion, he is involved in re-designing advisory compliance experiences for investment advisers, brokers and portfolio management firms. Earlier roles span product ownership in trading and fintech platforms, product infrastructure and business systems analysis.",
        "As an educator, Ritesh mentors working professionals and helps people move into high-impact roles in AI-integrated product management, Agile delivery and business analysis. His approach connects product thinking with hands-on practice: discovering the right problem, defining a useful solution, prototyping it, building workflows and measuring adoption.",
      ],
    },
    expertise: [
      { title: "AI Product Management", body: "AI product lifecycle, opportunity framing, product discovery, value definition, adoption and measurement" },
      { title: "Product strategy & vision", body: "Defining users, problems and long-term impact; shaping product direction, strategic choices and outcome-led roadmaps" },
      { title: "Agile methodology & delivery", body: "Scrum, Kanban and Scrumban; sprint planning, prioritisation, collaboration and iterative delivery" },
      { title: "Product roadmaps & requirements", body: "Now–Next–Later and goal-oriented roadmaps, discovery, PRDs, epics, user stories and acceptance criteria" },
      { title: "Design thinking & MVP development", body: "Lean UX thinking, user journeys, prototyping and turning product vision into testable minimum viable products" },
      { title: "Technical product architecture", body: "APIs, microservices, low-latency systems and complex product environments, aligning business needs with engineering execution" },
    ],
    credentials: [
      "Professional Scrum Product Owner – Advanced",
      "Artificial Intelligence, Machine Learning & Deep Learning",
      "Agile Project Management",
      "Certified Business Analysis Program",
    ],
    focus: [
      { title: "Product discovery & strategy", body: "Problem discovery, customer needs, workflow mapping and AI opportunity assessment." },
      { title: "Product definition & design", body: "Product requirements, user journeys, PRDs, prototyping and usability testing." },
      { title: "AI workflows & automation", body: "LLM-powered workflows, no/low-code tools, app connections and quality checks." },
      { title: "Product analytics & metrics", body: "Activation, adoption, experimentation, dashboards and success measures." },
      { title: "Agile execution", body: "Roadmaps, backlog definition, sprint planning, iterative delivery and stakeholder alignment." },
      { title: "Launch & adoption", body: "Responsible AI, risk reviews, change management, launch planning and ROI estimates." },
    ],
    approachTitle: "His approach to learning",
    approach:
      "“Anyone can transform — it simply takes the compass of mentorship, the grind of practice, and the fuel of consistency.” Ritesh’s learning approach is built around doing: learners discover real problems, translate them into product requirements, prototype and build practical AI workflows, test their solutions and learn to measure whether people actually use them. The goal is not just to understand product and AI concepts, but to develop the confidence and discipline to apply them in real work.",
    links: [
      { label: "LinkedIn", href: "https://www.linkedin.com/in/ritesh-pandey-bb930264/", display: "linkedin.com/in/ritesh-pandey-bb930264" },
    ],
  },
];

export const FOOTER_COLUMNS: FooterColumn[] = [
  { title: "Career tracks", links: TRACKS.map((t) => ({ label: t.title, href: t.href ?? "/courses#compare" })) },
  {
    title: "Programme",
    links: [
      { label: "Programme+", href: "/programme-plus" },
      { label: "Certification", href: "/certification" },
      { label: "Verify a certificate", href: "/certification#verify" },
      { label: "Trainers", href: "/trainers" },
    ],
  },
  {
    title: "For employers",
    links: [
      { label: "Hire from us", href: "/hire-from-us" },
      { label: "Become a partner consultancy", href: "/hire-from-us#consultancies" },
    ],
  },
];

export const TRACK_FAMILIES: { family: Track["family"]; eyebrow: string; title: string }[] = [
  { family: "Data", eyebrow: "Data tracks", title: "Build the data that AI runs on." },
  { family: "Build", eyebrow: "Build tracks", title: "Ship AI systems into production." },
  { family: "Product", eyebrow: "Products & Business transformation tracks", title: "Decide what gets built, and why." },
];

/** Shared footer copy. */
export const FOOTER_COPY = {
  tagline: "Learn AI. Build real systems. Create impact.",
  note: "Issued by the AI4Impact Institute of Applied AI (IIAA) in academic collaboration with XYZ University. Final wording is subject to the approved collaboration language.",
  legal: `© 2026 ${COMPANY_NAME} AI4Impact is a brand owned and managed by ${COMPANY_NAME} Professional certificates are not academic degrees. Career support does not guarantee employment.`,
  legalRight: "Learner data is handled in line with the DPDP Act 2023.",
  policies: [{ label: "About us", href: "/about" }, { label: "Contact us", href: "/contact" }, ...POLICY_LINKS],
};

export const CERT_TIERS = {
  completion: {
    eyebrow: "What you get by finishing",
    title: "Course completion",
    subtitle: "You watched the lessons and submitted the work.",
    items: ["90%+ of lessons completed", "All weekly assignments submitted", "Quizzes attempted"],
    footer: "Record of completion in your learner profile",
  },
  professional: {
    eyebrow: "What employers can verify",
    title: "Professional certificate",
    subtitle: "You proved you can do the work, under assessment.",
    items: [
      "Overall assessed score of 70% or more",
      "Capstone passed by an independent reviewer",
      "Capstone defence: a recorded walkthrough and Q&A",
    ],
    footer: "Verifiable certificate with credential ID and QR code",
  },
};

export const CERT_ISSUERS = [
  { icon: "shield", title: "IIAA", body: "Sets the assessment standard, reviews capstones and issues certificates." },
  { icon: "university", title: "XYZ University", body: "Academic collaboration on curriculum and assessment design." },
  { icon: "employer", title: "Employers", body: "Verify any certificate by credential ID or QR code." },
] as const;

/** Numbered to match the markers on `<Certificate annotated />`. */
export const CERT_ANATOMY = [
  { title: "Learner name", body: "The legal name you register with, checked at enrolment." },
  { title: "Professional certificate title", body: "Names the role-led track, not a generic course." },
  { title: "Course", body: "The track and core weeks you completed." },
  { title: "Capstone", body: "The capstone you built and defended." },
  { title: "Assessment", body: "Your result band after independent review." },
  { title: "Issue date", body: "When the certificate was awarded." },
  { title: "Credential ID", body: "A unique ID that employers can look up." },
  { title: "Verification QR / URL", body: "Scan or visit to confirm it is genuine." },
  { title: "Authorised signatures", body: "Signed for IIAA and the academic partner." },
];

export const SCORE_WEIGHTS = [
  { label: "Capstone", weight: 40, color: "bg-(--teal-600)" },
  { label: "Projects", weight: 30, color: "bg-(--navy-800)" },
  { label: "Weekly assignments", weight: 20, color: "bg-(--amber-500)" },
  { label: "Quizzes", weight: 10, color: "bg-(--slate-300)" },
];

export const PROGRAMME_PLUS = {
  price: "₹24,999",
  internationalPrice: "$329",
  journey: ["Learn", "Build", "Intern", "Practise", "Apply", "Interview"],
  modules: [
    {
      number: "01",
      title: "Real-World Internship",
      description: "3 months on a live project, with mentor reviews.",
      note: "Freshers and recent graduates only. Subject to eligibility and project availability.",
      items: [
        "Fintech-first or alternative-domain project",
        "Weekly mentor reviews",
        "Internship certificate and recommendation letter on successful completion",
      ],
    },
    {
      number: "02",
      title: "Interview Builder",
      description: "CV review, 10 AI-assisted mock interviews and a plan to improve.",
      items: [
        "CV and LinkedIn review against target roles",
        "10 AI-assisted mock interview sessions",
        "Written feedback after each session",
        "Personal improvement plan",
      ],
    },
    {
      number: "03",
      title: "Recruitment Support",
      description: "Recommendations through 10+ recruitment and consultancy relationships.",
      items: [
        "Profile shared with suitable recruitment and consultancy partners",
        "Recommendations for Indian and international opportunities",
        "Application guidance for each recommendation",
      ],
    },
    {
      number: "04",
      title: "Weekly Group Clarification",
      description: "A recurring live session every week for questions and reviews.",
      items: [
        "Live group session each week",
        "Bring blockers from labs, projects and interviews",
        "Recordings available afterwards",
      ],
    },
    {
      number: "05",
      title: "Personal Handholding",
      description: "Five individual 30-minute sessions, booked when you need them.",
      items: [
        "Five 30-minute one-to-one sessions",
        "Use them for scoping, reviews or career direction",
        "Booked through your learner dashboard",
      ],
    },
  ] as { number: string; title: string; description: string; note?: string; items: string[] }[],
  notGuaranteed: [
    "Employment, interviews or a specific salary — hiring decisions are made by employers.",
    "An internship for every learner — places depend on eligibility and project availability.",
    "Visa sponsorship or work authorisation for international roles.",
  ],
};

export const HIRE = {
  benefits: [
    {
      icon: "verified",
      title: "Verified skills",
      body: "Every candidate carries a verifiable credential ID and a scored capstone.",
    },
    {
      icon: "tested",
      title: "Project-tested",
      body: "Fintech-first capstones mean candidates have shipped realistic, domain-relevant work.",
    },
    {
      icon: "shortlist",
      title: "Role-matched shortlists",
      body: "We shortlist by role, level and location so you only see relevant profiles.",
    },
  ] as const,
  consultancy: {
    title: "Recruitment consultancies",
    body: "Join our Exclusive Hiring Network to receive pre-screened candidates in India and abroad. Partner consultancies must never charge learners.",
  },
  disclaimer:
    "AI4Impact provides career support and recommendations. It does not guarantee employment, interviews, a specific salary or visa sponsorship. Hiring decisions are made by employers.",
};

export const LOGIN_FEATURES = [
  { icon: "recordings", title: "Recorded sessions", body: "Pick up every module where you left off." },
  { icon: "calls", title: "Weekly clarification calls", body: "Join live calls and see the recordings." },
  { icon: "projects", title: "Projects & capstone", body: "Submit work and read your mentor’s feedback." },
  { icon: "certificates", title: "Certificates", body: "Download and share verifiable credentials." },
] as const;

/** Canonical student portal. Fixed here so a stale deployment env value cannot send students to the old Amplify host. */
export const STUDENT_PORTAL_URL = "https://learn.ai4impact.in";

/** Keep marketing-only tracks on guidance until their backend catalog entry is ready. */
export function getTrackAction(track: Track | undefined) {
  const slug = track?.href?.split("/").pop();
  if (!slug || track?.demoCheckoutEnabled === false) {
    return { href: "#guidance", label: "Book free guidance" };
  }
  return {
    href: `${STUDENT_PORTAL_URL}/courses/${encodeURIComponent(slug)}`,
    label: "Enroll Now",
  };
}

/** /contact page: callback topics, call windows and direct channels. */
export const CONTACT = {
  phone: "+91 90003 88630",
  topics: [
    "Forward Deployed AI Engineer",
    "Data & AI Platform Engineer",
    "Data Science, Analytics & Decision Intelligence",
    "Applied AI & Machine Learning Engineer",
    "Generative AI & Agentic Systems Engineer",
    "AI Product & Automation Builder",
    "Programme+",
    "Hiring from AI4Impact",
    "Something else",
  ],
  callTimes: [
    { label: "Morning", hours: "9am – 12pm" },
    { label: "Afternoon", hours: "12pm – 4pm" },
    { label: "Evening", hours: "4pm – 8pm" },
  ],
  location: "Hyderabad, Telangana, India",
};

/** /about page copy. */
export const ABOUT = {
  principles: [
    {
      title: "Build, not just watch",
      body: "Every career track is organised around real systems you design, ship and defend, so your portfolio shows work an employer can inspect.",
    },
    {
      title: "Taught by practitioners",
      body: "Trainers are working engineers and data leaders who review your projects and run live sessions, not just recorded lectures.",
    },
    {
      title: "A clear path into the role",
      body: "Programme+ adds internships, CV building, mock interviews and recruitment support for learners who want help making the move.",
    },
    {
      title: "Honest about outcomes",
      body: "Professional certificates are not academic degrees, and career support does not guarantee employment. We say so up front.",
    },
  ],
};
