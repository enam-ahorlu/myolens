# Model Card: MyoLens Movement Segmentation Ensemble

**Version** `3.1.0` · **Built** 2027-01-01T17:35:05Z · **Status** verified, not clinically validated

---

## 1. What this is

A two-member soft-vote ensemble that assigns one of four lower-limb movement classes to each 250 ms window of nine-channel surface electromyography, from the 500 ms around its centre (ADR-009). In MyoLens it does **not** produce a clinical finding. It produces a first-pass segmentation of a recording into task bouts, which a clinician reviews and corrects before any metric is computed.

| Member | File | SHA-256 (first 16) | Size |
|---|---|---|---|
| SVM (Freq-72, RBF) | `svm_freq72.onnx` | `38234cba73e463f9` | 4,917 KB |
| ResNet-SE + channel dropout | `resnet_se_cd.onnx` | `a5a8caa79024c849` | 133 KB |
| ResNet external weights | `resnet_se_cd.onnx.data` | | 2,170 KB |

**Both ResNet files must be deployed together.** The `.onnx` holds the graph; the weights live in the sidecar `.data`. Shipping one without the other fails at load time.

**Classes, in fixed order:** `["DNS", "STDUP", "UPS", "WAK"]`, descending stairs, sit-to-stand, ascending stairs, level walking. This order is hard-coded on both sides of the ensemble. It is not derived from the data at runtime, because deriving it is how the two members' probability columns silently stop aligning.

**Combination rule:** unweighted arithmetic mean of the two probability vectors, then `argmax`. No weighting, no calibration layer.

**A third vote, for some participants.** After five recordings that a reviewer marked as fully checked, a small model of that participant joins as an equal third vote (ADR-010). It can be switched off. The scores in §6 are without it.

---

## 2. Intended use

**In scope.** Research and clinical-education analysis of multi-task sEMG recordings from able-bodied and mildly-impaired ambulatory adults, using the montage in §4, where a human reviews and approves the segmentation before it is used.

**Out of scope, explicitly.**

- **Not a medical device.** Not for diagnosis, treatment, or clinical decision-making.
- **Not validated on any clinical population.** Trained and evaluated entirely on healthy adults. Performance on hemiparetic, post-arthroplasty, amputee or cerebral-palsy gait is unknown (for walking after a stroke, see the failure modes in section 6), and the failure would be silent, because a softmax returns high confidence on inputs unlike anything it has seen. MyoLens guards this with a Mahalanobis out-of-distribution check that refuses rather than guesses.
- **Not a controller.** The model originates in a prosthetic-control thesis, where a descending-stairs-read-as-walking error is a fall risk. MyoLens has no controller and no fall. That confusion is tracked here as a *review-priority* signal, not a safety claim.
- **Not for any other montage.** See §4.

---

## 3. Training data

26,400 windows of 500 ms from healthy adults in six public datasets (ADR-011, ADR-012). Only SIAT-LLMD has all nine muscles. A muscle that a recording lacks is zero after scaling, and half of the SIAT-LLMD windows are cut down to another set's muscles.

| Dataset | People | Windows | Muscles used | Licence |
|---|---|---|---|---|
| SIAT-LLMD | 37 | 12,000 | 9 | CC0 1.0 |
| ENABL3S (Hu et al., 2018, doi:10.6084/m9.figshare.5362627) | 10 | 4,000 | 5 | none stated on its page |
| MyPredict 1 and 3 (Schulte, 4TU.ResearchData, MyPredict 1: doi:10.4121/20418720) | 10 and 10 | 4,000 | 4 | CC BY 4.0 |
| Camargo et al. (2021, Mendeley Data, fcgm3chfff, k9kvm5tn3f, jj3r5f9pnf) | 22 | 4,000 | 6 | CC BY 4.0 |
| Van Criekinge et al. (2023, doi:10.1038/s41597-023-02767-y), able-bodied people of 50 and over, walking only | 45 | 2,400 | 4 | CC0 1.0 |

The five other datasets were cut into windows, filtered and scaled. Their recordings are not in this repository.

**SIAT-LLMD**. Wei, W., Tan, F., Zhang, H., Mao, H., Fu, M., Samuel, O. W., & Li, G. (2023). Surface electromyogram, kinematic, and kinetic dataset of lower limb walking for movement intent recognition. *Scientific Data*, 10, 358. https://doi.org/10.1038/s41597-023-02263-3

- 40 healthy adults, ethics approval **SIAT-IRB-210315-H0555**
- Licence **CC0 1.0 Universal**, a public-domain dedication. Redistribution is unrestricted and attribution is not legally required; it is given here as a matter of academic practice and to satisfy examination Rule 6.
- 26,347 windows in the whole dataset, across the four classes: STDUP 14,686 (55.7%), UPS 4,550, DNS 4,069, WAK 3,042

**Split.** Trained on **37 SIAT-LLMD subjects** and everyone in the other datasets above (MyPredict 1 and 3 may share people). Subjects **10, 13 and 22** were held out entirely and never contributed to training, validation or model selection. The thesis identifies one of the three as among the hardest, one among the easiest and one middling. Twenty of the people trained on formed the deep model's early-stopping validation set (listed in `manifest.json`).

---

## 4. Input contract

**The model will produce confident nonsense on a non-conforming montage.** MyoLens rejects such uploads at the API rather than attempting to map them.

| # | Channel (exact string) | Group |
|---|---|---|
| 1 | `sEMG: tensor fascia lata` | hip abductor |
| 2 | `sEMG: rectus femoris` | knee extensor |
| 3 | `sEMG: vastus medialis` | knee extensor |
| 4 | `sEMG: semimembranosus` | knee flexor |
| 5 | `sEMG: upper tibialis anterior` | dorsiflexor |
| 6 | `sEMG: lower tibialis anterior` | dorsiflexor |
| 7 | `sEMG: lateral gastrocnemius` | plantarflexor |
| 8 | `sEMG: medial gastrocnemius` | plantarflexor |
| 9 | `sEMG: soleus` | plantarflexor |

**Unilateral, one leg.** No bilateral or symmetry metric is derivable from this montage, and none is offered.

**Signal chain:** sample rate **1920 Hz** · band-pass 20–450 Hz, 4th order · linear envelope 50 ms · window **480 samples (250 ms)** · step **240 samples (125 ms)** · seen by the models **960 samples (500 ms)** centred on the window, moved inward at the ends of the recording; for the ResNet the envelope is averaged in pairs to 480 points.

> **On the sampling rate.** The recordings are 1920 Hz, `meta["fs"] = 1920.0001344`, and 480 ÷ 1920 = 0.250 s exactly. The originating thesis states 2000 Hz; that figure is incorrect, though the 250 ms window it describes is right. Separately, the feature extractor **hard-codes 2000.0** when computing mean and median frequency, so those two feature families carry a constant scale factor of 2000/1920 ≈ 1.042. Per-column z-scoring absorbs a constant scale exactly, so no classification result is affected, but **the serving feature extractor must keep the 2000.0 constant**, because reproducing the model matters more than being right about hertz. Any MNF or MDF quoted in absolute Hz elsewhere is ~4% high.

**Feature vector (SVM), 72 dimensions, feature-major**, eight blocks of nine channels, in this order:

`MAV · RMS · WL · ZC · WAMP · MNF · MDF · log1p(spectral power)`

Zero-crossing and Willison-amplitude thresholds both 1e-6. Spectrum via `rfft`, no window function, no detrend, no zero-padding.

---

## 5. Normalisation: read this before deploying

**Both graphs expect input that has already been normalised. Neither performs normalisation internally, and no normalisation statistics ship with them.**

The thesis's per-subject z-score is *transductive*: every subject, including held-out ones, is standardised by that subject's own statistics. There is consequently nothing to fit and persist. A wearable device would have to accumulate the wearer's own windows and estimate statistics online, the causal problem that costs about 4 percentage points.

MyoLens does not have that problem, because it analyses a complete uploaded recording. The service computes statistics **from the assessment session itself, over the whole recording**, which is exactly the condition under which the headline figures were measured.

- **SVM path:** per feature column, over the session's windows. Population standard deviation (ddof = 0), `sd < 1e-8 → 1.0`.
- **ResNet path:** per channel, pooled over the session's windows *and* time (axes 0 and 2). Same ddof and guard.

Statistics are never shared between participants or between sessions.

---

## 6. Performance

Two different things get called "accuracy" here, and conflating them is the most likely way to mislead a reader.

### Held-out subjects (this artefact)

Subjects 10, 13, 22 · n = 1,983 windows · computed on CPU, the serving device.

| Model | Macro-F1 | Balanced accuracy |
|---|---|---|
| SVM Freq-72 | 0.8366 | 0.8402 |
| ResNet-SE+CD | 0.9355 | 0.9313 |
| **Soft-vote ensemble** | **0.9510** | **0.9472** |

**n = 3 subjects. This is indicative, not a substitute for the figure over 40 subjects below.** With a ~29 percentage-point spread in per-subject difficulty, three subjects cannot characterise the distribution.

### Subjects left out (n = 40)

| Configuration | Version 3.1.0, served | Version 2.0.0 | 250 ms, the thesis |
|---|---|---|---|
| SVM Freq-72, per-subject norm | 0.806 | 0.827 | 0.777 |
| ResNet-SE+CD | 0.913 | 0.935 | 0.840 |
| **Soft-vote ensemble, transductive** | **0.918** | 0.935 | 0.858 |
| Soft-vote ensemble, causal 100-window buffer | not measured | not measured | 0.817 |

Single windows, without the clean-up. Version 3.1.0 was tested with people left out in groups of eight and two seeds, the other two one at a time, so the columns are not fully alike. In the same test the recipe of version 3.0.0 scores 0.924. MyoLens showed 0.930 for it, from an earlier test at 1000 Hz with three seeds, where version 2.0.0's recipe scored 0.932. In SIAT-LLMD each recording holds one movement, so on continuous sessions the gain from 500 ms is smaller: 1.9 and 3.8 points on two other datasets, with the clean-up (ADR-009).

**0.918 is the figure MyoLens reports**, because whole-session transductive normalisation is the regime MyoLens actually runs in. **0.817 is the figure a real-time wearable would see**, and it is quoted alongside so no reader assumes the number transfers to a device. Reporting the causal figure here would understate the system, which is no more honest than overstating it.

### Continuous sessions from another laboratory

The served recipe, with the judged dataset left out of training, its own four to six muscles, full clean-up and three seeds. Version 2.0.0 was scored with its served files. It had never practised with missing muscles, so the difference overstates what a nine-muscle session gains.

| Dataset | People | Version 2.0.0 | Version 3.0.0 | Bouts missed | Found bouts that are false |
|---|---|---|---|---|---|
| ENABL3S | 10 | 0.517 | 0.778 | 6.1% | 20.3% |
| MyPredict 3 | 10 | 0.643 | 0.886 | 0.2% | 3.8% |
| Camargo | 22 | 0.871 | 0.968 | 1.5% | 8.4% |

**One rule of the first test failed.** Against the same training without the continuous recordings, the gain was 16.6 points on ENABL3S and 6.4 on MyPredict 3, but only 0.3 on Camargo, where 1.5 was asked (ADR-011). The gain with all nine muscles in a continuous session is not known, because no public recording has them.

**Version 3.1.0 on the same datasets.** Older walkers were added to the training data (ADR-012). On a part of each dataset (12 circuits, 2 trials, or every third recording per person; two seeds) the recipe scores 0.771, 0.872 and 0.973 in the order of the table, against 0.751, 0.876 and 0.967 for the recipe of version 3.0.0 on the same parts.

### Continuous sessions from the same laboratory (two datasets)

These are not the served models. The same method was trained on each dataset's own muscles, one person left out at a time, 10 people each, with 500 ms slices and the full clean-up. A bout is missed when none of its slices are right, and false when a found bout touches no true bout of that movement.

| Dataset | Macro-F1 | Leaving out slices within 250 ms of a change | Bouts missed | Found bouts that are false |
|---|---|---|---|---|
| ENABL3S | 0.910 | 0.944 | 1.4% | 2.0% |
| MyPredict 1 | 0.918 | 0.959 | 7.5% | 3.8% |

More than half of the wrong slices lie within 250 ms of a change of movement. The start and end of a bout are therefore less certain than its label.

### Agreement with the calibration

The calibration page shows how much of a calibration the models name correctly, averaged over the four movements (the first 40 slices of each). It was tested on 31 December 2026 on ten people from each of the two continuous datasets, with six-muscle models trained on a third, not with the live models.

- **As a hint, it passed.** Its rank correlation with the person's later session score was 0.55 (0.5 was asked for).
- **As an alarm, it failed.** A limit set on one dataset questioned 6 of 20 correct recordings, and in the other direction caught only 6% of recordings with their channels out of order. MyoLens therefore shows the figure without a pass mark and refuses nothing because of it.

### Known failure modes

- **Walking is recognised less well in older people.** On 30-second treadmill recordings from another laboratory, version 3.1.0 labels 99.9% of the time as walking in 70 adults aged 20 to 38, and 93% in 70 people aged 65 to 84 (91% in the men, 96% in the women). Version 3.0.0 gave 99.7% and 87%, version 2.0.0 97% and 79% (ADR-012). The missed time is mostly labelled stairs up. Walking speed did not explain the gap. Those sessions held only walking and two channels were filled by a neighbouring sensor, for both groups alike. Older people's stairs and sit-to-stand are untested. Check every bout by hand in older people.
- **Stroke survivors' walking is recognised less well.** In recordings with four of the nine muscles, overground, the served models label 96% of the time as walking on the affected leg of 44 stroke survivors, and as much on the other leg (version 3.0.0: 91% on both). In those who need a helping hand to walk it was 91% on the affected leg, as the mean of two training runs. Healthy older people from the same laboratory are in the training data, so part of this gain may come from the laboratory. Stairs and sit-to-stand are untested in patients. Training on stroke survivors themselves was tried and dropped: their recordings hold only walking, and stairs got worse in healthy people.
- **A second test of age found no gap.** Six-channel models trained on 10 healthy adults scored 99% in 28 able-bodied people aged 65 and over and 100% in 27 under 40. So the gap above may come from the training data of the version then served or from that treadmill set-up, and the advice to check older people's bouts by hand stands.
- **Stairs and level walking are the harder classes**, at 0.89 to 0.90 F1 against 0.99 for sit-to-stand on SIAT-LLMD.
- **Stairs up can be read as walking in a new laboratory.** On 119 men of Gait120, a dataset no version was trained on, version 3.1.0 scores 0.75 on single windows, against 0.92 on SIAT-LLMD. Sit-to-stand, walking and stairs down were recognised 97%, 93% and 83% of the time, but stairs up only 45%, and 36% of it was called walking. With the whole recording taken together, 57% of the stairs-up recordings came out right and 97 to 100% of the others. The steps there are only 10 cm high, which may be the reason; this was not tested separately. One channel was empty, one borrowed and one replaced by its neighbour, but filling them differently changed little. Check stairs-up bouts by hand, above all on low steps.
- **Subject difficulty is a property of the data, not the model**, the same subjects are hard for every model tried (cross-model correlation r = 0.74–0.83). MyoLens surfaces a predicted-difficulty band from the OOD distance for this reason.
- **Per-window classification alone produces physiologically impossible transitions.** MyoLens averages the probabilities of nine neighbouring windows, applies a 5-window majority vote and joins bouts under 0.75 s to a neighbour before constructing bouts (ADR-007). This layer is not part of the model.
- **Sit-to-stand is 55.7% of the SIAT-LLMD windows.** Its high score is not imbalance inflation, precision and recall are both high and closely matched, and downsampling it by 74% moved its F1 by under 1.2 pp.
- **There is no rest class.** Rest is labelled only within the sit-to-stand recordings, where it is 12,704 of 14,686 windows (86.5%). The models therefore learned rest as sit-to-stand, and sitting or standing still is usually labelled that way.
- **A recording cut down to a few movements is read less well.** Normalisation uses the session's own statistics. On continuous sessions of 42 people from three other laboratories, with their pauses and turns left in, a missing movement cost nothing measurable (-0.1 points of macro-F1 after unticking it; models of the same recipe that never saw that laboratory). In assembled sessions that held only the four movements it cost 7.8 points over 40 subjects with the 250 ms models of version 1, and 1.8 points with version 3.0.0 in the three held-out subjects, which is too few to rely on. Leaving a movement ticked that was not performed cost about 1.9 points on the continuous sessions. Blending in the calibration's statistics is off, because it lost 3.7 points on real continuous sessions (ADR-006).

---

## 7. Verification

Technical-debt item **TD-05, paid**. Run in a Python 3.12 environment with `onnxruntime 1.28.0`, matching the serving container rather than the environment that produced the artefacts.

| Check | Result |
|---|---|
| SVM, ONNX vs native | max abs Δ **2.793e-05** |
| ResNet, ONNX vs native | max abs Δ **1.019e-06** |
| Soft vote, end to end | max abs Δ **1.395e-05** |
| Argmax agreement | **100%** on all three |
| Repeat run byte-identical | yes |

Tolerance 1e-4. An initial run failed at 2.097e-04 because the reference came from CUDA while ONNX ran on CPU; holding the device constant reduced the difference by a factor of 480, confirming the deviation was kernel difference and not export error. The tolerance was not relaxed.

**Determinism requires pinning.** The service sets `intra_op_num_threads = 1`, `inter_op_num_threads = 1`, `OMP_NUM_THREADS = 1`. Without these, ONNX Runtime's thread scheduling makes repeat runs non-identical.

---

## 8. Reproducibility

Seed 42 throughout. `cudnn.deterministic = True`, `cudnn.benchmark = False`, without them, two runs at the same seed differed by roughly half a point.

**SVM.** `SVC(kernel="rbf", C=1.0, gamma="scale", class_weight="balanced", probability=True, cache_size=500, random_state=42)`. No scaler in the pipeline; input arrives pre-normalised.

**ResNet-SE+CD.** `EMGResNet1D`, squeeze-and-excitation enabled, **557,276 parameters**. Adam, lr 1e-3, weight decay 1e-4, `CosineAnnealingLR(T_max=40)`, cross-entropy with balanced class weights, batch 512, up to 40 epochs, early stopping patience 7 on validation loss.

**Channel dropout, p = 0.2**, applied to training batches only, per sample and per channel, broadcast across all 480 points. **There is deliberately no `1/(1-p)` rescaling**, surviving channels are not scaled up, so training-time input energy sits about 20% below inference-time. This looks like a defect and is not: it is the configuration under which the thesis's 84.0% was obtained, and changing it would invalidate the comparison.

Version 3.1.0 was made by `older_train.py` and version 3.0.0 by `final_nine.py`, with the same functions. Version 2.0.0 was made by `final_models.py`, which calls the training and export functions of the thesis's `prepare_deployment_artifacts.py` on 500 ms windows. Version 1.0.0: `python prepare_deployment_artifacts.py --root . --out <dir>` in the thesis environment, then `verify_onnx_equivalence.py --artifacts <dir>` in the 3.12 environment.

---

## 9. Provenance and disclosure

These artefacts derive from my MSc thesis, *Surface Electromyography-Based Lower-Limb Movement Recognition Using Classical Machine Learning and Deep Learning Approaches*, a **prosthetic-control** thesis. The feature specification and both model architectures predate the CSCD602 examination period and are disclosed under Rule 12. They are treated as an external dependency.

MyoLens's non-control application is the one the thesis itself carves out in §5.8.1: *"for less safety-critical applications, such as gait-phase monitoring, activity logging, or rehabilitation progress tracking, a macro F1 of around 80% across four classes may well be enough, especially once temporal smoothing or confidence thresholds are added to reject low-certainty predictions."* MyoLens implements both named mechanisms.

**Citation:** Wei et al. (2023), *Scientific Data* 10:358, doi:10.1038/s41597-023-02263-3. CC0 1.0 Universal.
