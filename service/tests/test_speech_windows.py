import pytest

from meetingnotes.core.speech_windows import clean_regions, map_chunks, plan_windows

TRACK = 600.0


def test_clean_regions_sorts_joins_overlaps_and_drops_empty_ones():
    regions = [(5.0, 6.0), (1.0, 2.0), (1.5, 3.0), (3.0, 4.0), (7.0, 7.0), (9.0, 8.0), (-1.0, 0.5)]
    assert clean_regions(regions, 600.0) == [(0.0, 0.5), (1.0, 4.0), (5.0, 6.0)]


def test_no_regions_give_no_windows():
    assert plan_windows([], TRACK) == []


def test_close_regions_share_a_window():
    assert plan_windows([(1.0, 4.0), (6.0, 9.0), (12.0, 15.0)], TRACK, max_gap_s=5.0) == [(1.0, 15.0)]


def test_a_long_silence_starts_a_new_window():
    assert plan_windows([(1.0, 4.0), (9.5, 12.0)], TRACK, max_gap_s=5.0) == [(1.0, 4.0), (9.5, 12.0)]


def test_a_gap_of_exactly_the_limit_is_kept_inside():
    assert plan_windows([(0.0, 1.0), (6.0, 7.0)], TRACK, max_gap_s=5.0) == [(0.0, 7.0)]


def test_a_window_never_grows_past_the_limit():
    regions = [(0.0, 10.0), (11.0, 21.0), (22.0, 32.0), (33.0, 40.0)]
    assert plan_windows(regions, TRACK, max_window_s=30.0) == [(0.0, 21.0), (22.0, 40.0)]


def test_a_region_longer_than_a_window_is_kept_whole():
    regions = [(0.0, 2.0), (3.0, 80.0), (81.0, 83.0)]
    assert plan_windows(regions, TRACK, max_window_s=30.0) == [(0.0, 2.0), (3.0, 80.0), (81.0, 83.0)]


def test_regions_at_the_very_start_and_end_of_the_track_are_kept():
    assert plan_windows([(0.0, 2.0), (598.0, 600.0)], TRACK) == [(0.0, 2.0), (598.0, 600.0)]


def test_windows_follow_the_track_order_and_never_overlap():
    regions = [(50.0, 51.0), (0.0, 3.0), (2.0, 4.0), (100.0, 140.0), (20.0, 25.0)]
    windows = plan_windows(regions, TRACK)
    assert windows == sorted(windows)
    assert all(a[1] <= b[0] for a, b in zip(windows, windows[1:], strict=False))


def test_chunks_are_shifted_by_the_window_start_exactly():
    assert map_chunks([(0.0, 2.5), (2.5, 4.0)], (90.0, 150.0)) == [(90.0, 92.5), (92.5, 94.0)]


def test_mapping_across_several_windows_keeps_each_in_its_own_place():
    windows = plan_windows([(10.0, 12.0), (40.0, 45.0), (300.0, 310.0)], TRACK)
    mapped = [map_chunks([(0.0, 1.0)], w)[0] for w in windows]
    assert mapped == [(10.0, 11.0), (40.0, 41.0), (300.0, 301.0)]


def test_chunk_times_are_clamped_to_the_window():
    assert map_chunks([(-1.0, 3.0), (2.0, 30.0)], (10.0, 20.0)) == [(10.0, 13.0), (12.0, 20.0)]


def test_a_start_after_the_window_end_lands_on_the_end():
    assert map_chunks([(15.0, 16.0)], (10.0, 20.0)) == [(20.0, 20.0)]


def test_starts_never_go_back_and_ends_never_precede_starts():
    mapped = map_chunks([(5.0, 6.0), (4.0, 4.5), (7.0, 6.0)], (100.0, 130.0))
    assert mapped == [(105.0, 106.0), (105.0, 105.0), (107.0, 107.0)]
    starts = [s for s, _ in mapped]
    assert starts == sorted(starts)
    assert all(e >= s for s, e in mapped)


def test_no_chunks_map_to_nothing():
    assert map_chunks([], (1.0, 2.0)) == []


@pytest.mark.parametrize("start", [0.0, 0.1, 29.9])
def test_mapping_is_exact_for_sample_aligned_windows(start):
    window = (start + 1234 / 16_000, start + 10.0)
    ((track_start, _),) = map_chunks([(1.0, 2.0)], window)
    assert track_start == pytest.approx(window[0] + 1.0, abs=1e-9)


def test_regions_are_clamped_to_the_track_length():
    assert clean_regions([(590.0, 600.4), (600.2, 601.0)], 600.0) == [(590.0, 600.0)]
    assert plan_windows([(598.0, 612.0)], 600.0) == [(598.0, 600.0)]


@pytest.mark.parametrize("end", [None, -1.0])
def test_a_chunk_without_an_end_runs_to_the_window_end(end):
    assert map_chunks([(1.0, 2.0), (3.0, end)], (10.0, 20.0)) == [(11.0, 12.0), (13.0, 20.0)]


def test_a_chunk_without_a_start_starts_where_allowed():
    assert map_chunks([(2.0, 3.0), (None, 4.0)], (10.0, 20.0)) == [(12.0, 13.0), (12.0, 14.0)]
