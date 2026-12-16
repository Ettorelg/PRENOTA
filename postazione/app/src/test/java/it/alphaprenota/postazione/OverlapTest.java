package it.alphaprenota.postazione;

import org.junit.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.Assert.*;

public class OverlapTest {
    static final long M = 60_000L;
    final List<Overlap.Slot> slots = Arrays.asList(
            new Overlap.Slot("a", "anna", 600 * M, 645 * M, "CONFIRMED"),
            new Overlap.Slot("b", "anna", 700 * M, 730 * M, "CANCELLED"),
            new Overlap.Slot("c", "luca", 600 * M, 660 * M, "ARRIVED"),
            new Overlap.Slot("d", "anna", 800 * M, 830 * M, "NO_SHOW"));

    @Test public void overlapSameStaff() { assertEquals("a", Overlap.find(slots, "anna", 630 * M, 660 * M, null).id); }
    @Test public void containedOverlap() { assertNotNull(Overlap.find(slots, "anna", 610 * M, 620 * M, null)); }
    @Test public void adjacentIsFine() { assertNull(Overlap.find(slots, "anna", 645 * M, 700 * M, null)); assertNull(Overlap.find(slots, "anna", 570 * M, 600 * M, null)); }
    @Test public void otherStaffIgnored() { assertNull(Overlap.find(slots, "marco", 600 * M, 660 * M, null)); }
    @Test public void cancelledAndNoShowIgnored() { assertNull(Overlap.find(slots, "anna", 700 * M, 730 * M, null)); assertNull(Overlap.find(slots, "anna", 800 * M, 830 * M, null)); }
    @Test public void excludeSelf() { assertNull(Overlap.find(slots, "anna", 600 * M, 645 * M, "a")); }
}
