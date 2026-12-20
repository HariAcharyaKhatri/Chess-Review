# Opening data and build notes

The files are a local research and training catalogue. An entry records a named sequence or position. It does not assert strength, popularity, accuracy, player familiarity or a win probability. Some sequences are traps, mistakes or short mates.

## Sources

- Chess Review baseline at [5133c7a](https://github.com/HariAcharyaKhatri/Chess-Review/blob/5133c7ab5228ec57011b293cc50e3667b917c9fe/src/chess/openingsData.json). All 3,865 records retain their original data and order. The project identifies this catalogue as derived from Lichess under CC0.
- [Lichess contributors, chess-openings](https://github.com/lichess-org/chess-openings/tree/48a8c0e733facfdc9a3723fe882e51ec28014074), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), volumes a.tsv through e.tsv. This snapshot supplies one additional line after matching the baseline. The two Caro-Kann sequences are both legal and remain distinct.
- [JeffML/eco.json](https://github.com/JeffML/eco.json/tree/36cfd9227f553dec1d39ee20fa0775eea8f8e165), maintained by JeffML, originally compiled by Ömür Yanıkoğlu. Files ecoA.json through ecoE.json, published under the MIT license. The original notice is included in data/LICENSE-eco.txt. Keep it in source and distributed copies. The upstream catalogue combines multiple sources, including SCID, Lichess, ChessGraph, Wikibooks and others. The original source tags are preserved in data/provenance.json. The compilation contributes 8,858 new sequences after legal replay and sequence deduplication. No interpolated file, commentary, game statistics, engine evaluations or aliases from the auxiliary metadata were imported. Do not describe this entire combined catalogue as CC0.

## Offline assets

- data/openingsData.json uses the app's existing array of {eco, name, moves}. Moves are space-separated canonical SAN starting from the standard position. Row IDs in the graph equal zero-based array indices. Do not sort or filter the underlying array in place.
- data/openingGraph.json is an array of [positionKey, terminalRowIds, outgoingEdges]. Node 0 is the standard start. Each edge is [uci, san, nextNodeIndex, exampleLineRowId]. The last ID is one real line containing this edge. It is neither a ranking nor the opening already reached. Terminal IDs may be empty even when another known move exists. Pick a reachable matching sequence before a fallback label and preserve alternative names. The graph uses transpositions, so an example continuation can require a different prefix. Validate a suffix from the current board before display.
- positionKey is board placement, active colour, castling and legally capturable en passant field joined by spaces. Ignore both move counters for lookup. Keep them for displayed move numbers and review links. Use chess.js default fen() to canonicalize after loading a position. Never drop turn or castling rights.
- data/provenance.json maps each row to [layer, sourceReference, sourceTag]. The reference is a baseline array index, a TSV line, or an upstream JSON key. Keep this file out of the main browser bundle. Use data/manifest.json for checksums and derived totals. data/rejected.json is empty for this build.
- examples.json supplies deterministic test cases. These are legal example sequences. The forced mate fixture is a classification regression case, not advice to play that opening.

## Verification

Run node verify-openings.mjs from an unpacked folder within the Chess Review checkout after npm ci. The script resolves the project's chess.js package. It performs strict SAN replay against each graph transition and checks the manifest integrity. These tools do not require network access for normal verification.

To regenerate in a separate development directory, install Python 3.10+ and chess==1.11.2. Run python build_openings.py source-cache regenerated --fetch to fetch the pinned public files listed in inputs.json. Omit --fetch if already cached. A Git blob hash mismatch stops the build. Run node verify-openings.mjs regenerated to verify a rebuild. Use the shipped assets by default. There is no Python requirement for the web application or its ordinary build.

Pinned baseline rebuilds are for reproducibility. Reconcile changes on newer branches separately before writing the app's production files. Keep data and graph versions paired. Never mix IDs from different builds.
