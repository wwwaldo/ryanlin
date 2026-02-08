import Link from "next/link";

export default function HomePage() {
  return (
    <div className="homepage">
      <div className="container">
        <header>
          <h1>Ryan Lin &#x1F341;</h1>
          <p className="tagline">Building tools at the intersection of AI, interfaces, and things that are fun to play with.</p>
          <div className="links">
            <a href="https://github.com/maxholloway" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href="https://twitter.com/ryanlin_" target="_blank" rel="noopener noreferrer">Twitter</a>
            <a href="mailto:ryan@ryanlin.com">Email</a>
          </div>
        </header>

        <section>
          <h2>Projects</h2>
          <div className="project-grid">
            <a href="https://artificialartifacts.xyz" className="project" target="_blank" rel="noopener noreferrer">
              <div className="project-header">
                <span className="project-title">
                  <span className="project-icon">&#x269B;&#xFE0F;</span>
                  Artificial Artifacts
                </span>
                <span className="project-arrow">&rarr;</span>
              </div>
              <p className="project-description">
                Interactive toys for curious minds. Quark combiners, topology visualizations, and physics playgrounds.
              </p>
              <div className="project-tags">
                <span className="tag">react</span>
                <span className="tag">three.js</span>
                <span className="tag">education</span>
              </div>
            </a>

            <a href="https://invoicing.getnavigator.app" className="project" target="_blank" rel="noopener noreferrer">
              <div className="project-header">
                <span className="project-title">
                  <span className="project-icon">&#x1F4C4;</span>
                  Invoicing App
                </span>
                <span className="project-arrow">&rarr;</span>
              </div>
              <p className="project-description">
                Simple, beautiful invoicing for freelancers and small teams. Generate PDFs, track payments, get paid faster.
              </p>
              <div className="project-tags">
                <span className="tag">saas</span>
                <span className="tag">payments</span>
                <span className="tag">pdf</span>
              </div>
            </a>

            <a href="https://github.com/orgs/navigator-north/repositories" className="project" target="_blank" rel="noopener noreferrer">
              <div className="project-header">
                <span className="project-title">
                  <span className="project-icon">&#x1F9ED;</span>
                  Navigator Labs
                </span>
                <span className="project-arrow">&rarr;</span>
              </div>
              <p className="project-description">
                Agentic browsing environments and AI research. Building tools for human-AI collaboration.
              </p>
              <div className="project-tags">
                <span className="tag">ai</span>
                <span className="tag">agents</span>
                <span className="tag">research</span>
              </div>
            </a>

            <Link href="/distributed-tracing" className="project">
              <div className="project-header">
                <span className="project-title">
                  <span className="project-icon">&#x1F50D;</span>
                  Distributed Tracing
                </span>
                <span className="project-arrow">&rarr;</span>
              </div>
              <p className="project-description">
                Interactive trace visualization for microservices. Waterfall timelines, service maps, and latency analysis.
              </p>
              <div className="project-tags">
                <span className="tag">react</span>
                <span className="tag">d3</span>
                <span className="tag">sre</span>
              </div>
            </Link>

            <Link href="/json-explorer" className="project">
              <div className="project-header">
                <span className="project-title">
                  <span className="project-icon">&#x1F9E9;</span>
                  JSON Explorer
                </span>
                <span className="project-arrow">&rarr;</span>
              </div>
              <p className="project-description">
                Visual tool for exploring JSON data. Tree view, search, path copying, and type badges.
              </p>
              <div className="project-tags">
                <span className="tag">react</span>
                <span className="tag">tooling</span>
                <span className="tag">sre</span>
              </div>
            </Link>
          </div>
        </section>

        <section>
          <h2>About</h2>
          <p className="about">
            I&apos;m a mathematician and software engineer interested in AI systems, consciousness, and building things that feel good to use. Previously infrastructure at Reddit. Currently exploring the space between research and product.
            <br /><br />
            I also study Japanese.
          </p>
        </section>

        <footer>
          <p>Canada &middot; 2026</p>
        </footer>
      </div>
    </div>
  );
}
