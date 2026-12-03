package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.PacksScreen;
import net.minecraft.client.gui.Gui;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.packs.PackSelectionScreen;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Minecraft's resource pack screen is swapped for {@link PacksScreen}: only the allowed packs. Data pack screens still work. */
@Mixin(Gui.class)
abstract class GuiMixin {
	@Inject(method = "setScreen", at = @At("HEAD"), cancellable = true)
	private void mclauncher$allowedPacksOnly(Screen screen, CallbackInfo ci) {
		if (screen instanceof PackSelectionScreen
			&& screen.getTitle().getString().equals(Component.translatable("resourcePack.title").getString())) {
			ci.cancel();
			Gui gui = (Gui) (Object) this;
			gui.setScreen(new PacksScreen(gui.screen()));
		}
	}
}
