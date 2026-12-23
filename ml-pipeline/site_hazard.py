"""Will an aftershock be felt *here*? Mirrors backend-api/src/services/siteHazard.ts.

P(MMI >= k at site) = 1 - exp(-N4 * share_k)
  N4      expected number of M>=4 aftershocks in the forecast window
  share_k fraction of those that would reach MMI k at the site: Gutenberg-Richter
          magnitudes x the fitted spatial ETAS kernel x the Allen et al. (2012)
          hypocentral intensity equation including its published scatter.
Aftershocks are placed at the mainshock depth. MMI here is modelled, not measured.
"""
import numpy as np

MAG_MIN, MAG_MAX, MAG_STEP = 4.0, 8.5, .25
RINGS, SPOKES = 4, 8
B_VALUE = 1.0


def wells_radius(mag):
    return max(15., 1.5 * 10**(-2.44 + .59 * mag))


def median_mmi(mag, r_hyp, offset=0.):
    """Allen, Wald & Worden (2012), hypocentral-distance form."""
    r = np.maximum(.1, r_hyp)
    rm = np.maximum(0., -.209 + 2.042 * np.exp(np.asarray(mag) - 5.))
    far = np.where(r >= 50., .078 * np.log(np.maximum(r, 50.) / 50.), 0.)
    return 2.085 + 1.428 * mag - 1.402 * np.log(np.sqrt(r*r + rm*rm)) + far + offset


def mmi_sigma(r_hyp):
    return .82 + .37 / (1. + (r_hyp / 22.9)**2)


def upper_tail(z):
    """P(Z > z). Abramowitz-Stegun 7.1.26, kept identical in the Worker."""
    x = np.abs(z) / np.sqrt(2.)
    t = 1. / (1. + .3275911 * x)
    poly = t*(.254829592 + t*(-.284496736 + t*(1.421413741 + t*(-1.453152027 + t*1.061405429))))
    q = .5 * poly * np.exp(-x*x)
    return np.where(np.asarray(z) >= 0, q, 1. - q)


def site_shares(main_mag, depth_km, dist_km, offset, kernel, levels=(3., 4.)):
    """Share of M>=4 aftershocks reaching each MMI level. dist_km may be an array of sites."""
    dist = np.atleast_1d(np.asarray(dist_km, float))[:, None, None, None]
    off = np.broadcast_to(np.asarray(offset, float), dist.shape[:1])[:, None, None, None]
    scale = np.sqrt(kernel["D"] * np.exp(kernel["gamma"] * (main_mag - 4.)))
    radius = wells_radius(main_mag)
    inside = radius**2 / (radius**2 + scale**2)
    u = (np.arange(RINGS) + .5) / RINGS * inside
    ring = (scale * np.sqrt(u / (1. - u)))[None, :, None, None]
    angle = ((np.arange(SPOKES) + .5) * 2 * np.pi / SPOKES)[None, None, :, None]
    epi2 = np.maximum(0., dist**2 + ring**2 - 2*dist*ring*np.cos(angle))
    r_hyp = np.sqrt(epi2 + depth_km**2)
    lo = np.arange(MAG_MIN, MAG_MAX - 1e-9, MAG_STEP)
    weight = 10**(-B_VALUE*(lo-MAG_MIN)) - 10**(-B_VALUE*(lo+MAG_STEP-MAG_MIN))
    weight /= weight.sum()
    mmi = median_mmi(lo + MAG_STEP/2, r_hyp, off)
    sigma = mmi_sigma(r_hyp)
    return np.stack([(upper_tail((k - mmi) / sigma) * weight).sum(-1).mean((1, 2)) for k in levels], 1)


def probability(expected_m4, share):
    return 1. - np.exp(-np.maximum(0., expected_m4) * share)
