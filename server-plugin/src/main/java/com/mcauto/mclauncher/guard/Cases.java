package com.mcauto.mclauncher.guard;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/**
 * The advent calendar: one door per day for four weeks from December 14 (config: advent-start, advent-days), each holding one case.
 * Best case on the special days, next best on Sundays, then Saturdays, the rest are weekday cases.
 */
public final class Cases {
	public record Roll(Catalog.Item item, boolean duplicate) {}

	private final Catalog catalog;
	private final LocalDate first;
	private final int days;

	public Cases(Catalog catalog, int seasonYear) {
		this(catalog, seasonYear, MonthDay.of(12, 14), 28);
	}

	public Cases(Catalog catalog, int seasonYear, MonthDay start, int days) {
		this.catalog = catalog;
		this.first = start.atYear(seasonYear);
		this.days = Math.max(1, days);
	}

	public LocalDate firstDoor() { return first; }
	public LocalDate lastDoor() { return first.plusDays(days - 1); }

	public boolean isDoor(LocalDate d) { return !d.isBefore(firstDoor()) && !d.isAfter(lastDoor()); }

	/** Which case a door holds. */
	public Catalog.CaseType caseForDoor(LocalDate d) {
		String md = String.format("%02d-%02d", d.getMonthValue(), d.getDayOfMonth());
		if (catalog.specialDays.contains(md)) return catalog.caseFor("special");
		if (d.getDayOfWeek() == DayOfWeek.SUNDAY) return catalog.caseFor("sunday");
		if (d.getDayOfWeek() == DayOfWeek.SATURDAY) return catalog.caseFor("saturday");
		return catalog.caseFor("weekday");
	}

	/** Pick a rarity by the case's odds, then an item of that rarity, preferring ones the player doesn't own. */
	public Roll roll(Catalog.CaseType type, Set<String> owned, Random random) {
		List<String> rarities = new ArrayList<>();
		List<Integer> weights = new ArrayList<>();
		int total = 0;
		for (Map.Entry<String, Integer> e : type.odds().entrySet()) {
			if (e.getValue() <= 0 || pool(e.getKey(), Set.of()).isEmpty()) continue;
			rarities.add(e.getKey());
			weights.add(e.getValue());
			total += e.getValue();
		}
		if (total == 0) throw new IllegalStateException("Case " + type.id() + " has no items");
		int pick = random.nextInt(total);
		String rarity = rarities.get(rarities.size() - 1);
		for (int i = 0; i < rarities.size(); i++) {
			pick -= weights.get(i);
			if (pick < 0) { rarity = rarities.get(i); break; }
		}
		List<Catalog.Item> fresh = pool(rarity, owned);
		if (fresh.isEmpty()) {
			// Owns everything of that rarity: try any other rarity this case can give.
			List<Catalog.Item> any = new ArrayList<>();
			for (String r : rarities) any.addAll(pool(r, owned));
			fresh = any;
		}
		if (!fresh.isEmpty()) return new Roll(fresh.get(random.nextInt(fresh.size())), false);
		List<Catalog.Item> all = pool(rarity, Set.of());
		return new Roll(all.get(random.nextInt(all.size())), true);
	}

	private List<Catalog.Item> pool(String rarity, Set<String> exclude) {
		List<Catalog.Item> out = new ArrayList<>();
		for (Catalog.Item i : catalog.items.values()) if (i.enabled() && i.rarity().equals(rarity) && !exclude.contains(i.id())) out.add(i);
		return out;
	}
}
