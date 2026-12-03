package com.mcauto.mclauncher.mixin;

import com.mcauto.mclauncher.Splashes;
import net.minecraft.client.gui.components.SplashRenderer;
import net.minecraft.client.resources.SplashManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Only La Gran Serie's phrases on the title screen. */
@Mixin(SplashManager.class)
abstract class SplashManagerMixin {
	@Inject(method = "getSplash", at = @At("HEAD"), cancellable = true)
	private void mclauncher$ourSplash(CallbackInfoReturnable<SplashRenderer> cir) {
		cir.setReturnValue(Splashes.next());
	}
}
