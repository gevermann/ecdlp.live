-- Migration 0022: Refresh cached CP3-240 & MNT6-159 daily_challenges keys after
-- updating both curves to canonical RFC 9380 Appendix H.2 SSWU parameters
-- (cp3-240: Z = -4; mnt6-159: Z = 5, L = 36) while both have zero submissions.
--
-- Tagging derivation_version as stale triggers automatic in-place re-derivation
-- on the next Worker read with zero row deletions (preserving 100% of rows).

UPDATE daily_challenges
SET derivation_version = 'rfc9380-v1-stale-z'
WHERE curve_id IN ('cp3-240', 'mnt6-159')
  AND NOT EXISTS (
    SELECT 1 FROM submissions s
    WHERE s.curve_id = daily_challenges.curve_id
      AND s.round = daily_challenges.round
  );
