const BIN_SPECS = [
  {
    title: '27-gallon heavy-duty capacity',
    detail: '28" × 19" × 15" rigid interior holds about the same as a large moving box without sagging or splitting.',
  },
  {
    title: 'Stackable lids & rolling dollies',
    detail: 'Snap the hinged lids shut, stack bins evenly on top of each other, and roll a full column to the truck on included dollies.',
  },
  {
    title: 'Delivered nested to save space',
    detail: 'Empty bins arrive nested tightly inside each other on your porch or in your entry until you are ready to pack.',
  },
  {
    title: 'Sanitized & weather-tight',
    detail: 'Every bin and lid is washed, dried, and inspected between rentals to keep clothes, books, and gear dry in Arkansas rain.',
  },
]

export function BinsShowcase() {
  return (
    <section className="band band-white" id="the-bins">
      <div className="container bins-showcase-grid">
        <figure className="bins-photo-frame">
          <img
            src="/assets/arkbins-crates-stack.jpg"
            alt="ArkBins heavy-duty 27-gallon moving bins stacked with snap-shut lids and numbered QR decals"
            width={1152}
            height={864}
            loading="eager"
          />
          <figcaption className="bins-photo-caption">
            <span>27-gal heavy-duty bins</span>
            <span>Stackable snap lids</span>
            <span>Numbered QR decals</span>
          </figcaption>
        </figure>

        <div className="bins-showcase-copy">
          <h2>Stack them. Roll them. Skip the tape.</h2>
          <p>
            Each 27-gallon bin arrives clean, nested, and ready to fill alongside sturdy rolling dollies. Snap the lids shut, stack them four or five high, and wheel the whole stack straight out to your truck without folding boxes or fighting a tape gun.
          </p>

          <div className="bins-spec-grid">
            {BIN_SPECS.map((spec) => (
              <div key={spec.title} className="bins-spec-item">
                <strong>{spec.title}</strong>
                <span>{spec.detail}</span>
              </div>
            ))}
          </div>

          <div className="bins-showcase-actions">
            <a href="#packages" className="btn btn-primary">
              Compare packages
            </a>
            <a href="#faq" className="hero-text-link">
              Read common questions →
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}
