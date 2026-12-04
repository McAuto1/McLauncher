package com.mcauto.mclauncher.mixin;

import com.google.gson.JsonObject;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.llamalad7.mixinextras.sugar.Local;
import com.mcauto.mclauncher.Cosmetics;
import com.mcauto.mclauncher.TabBanner;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.PlayerTabOverlay;
import net.minecraft.client.multiplayer.PlayerInfo;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;

import java.util.List;

/** In the tab list, a player's row gets a small version of their McLauncher profile card banner behind it. */
@Mixin(PlayerTabOverlay.class)
abstract class PlayerTabOverlayMixin {
	// The third fill in extractRenderState is each row's background (after the header and the panel).
	@WrapOperation(
		method = "extractRenderState",
		at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/GuiGraphicsExtractor;fill(IIIII)V", ordinal = 2))
	private void mclauncher$cardBanner(GuiGraphicsExtractor graphics, int x0, int y0, int x1, int y1, int color, Operation<Void> original,
		@Local(name = "playerInfos") List<PlayerInfo> infos, @Local(name = "i") int i) {
		original.call(graphics, x0, y0, x1, y1, color);
		if (i < 0 || i >= infos.size()) return;
		JsonObject card = Cosmetics.cardFor(infos.get(i).getProfile().id());
		if (card != null) TabBanner.draw(graphics, x0, y0, x1, y1, card);
	}
}
